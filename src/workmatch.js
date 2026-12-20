import api, { route } from '@forge/api';

// ---------- helpers ----------
const clean = (v) => (v || '').trim().toUpperCase();
const itemKey = (p) => clean(p?.issueKey || p?.context?.jira?.issueKey);

function lineAfter(label, text) {
  const m = text.match(new RegExp(`^\\s*\\**${label}\\**\\s*:\\s*(.+)$`, 'im'));
  return m ? m[1].trim() : '';
}
const listAfter = (label, text) =>
  lineAfter(label, text).split(/[,;]/).map((s) => s.trim()).filter(Boolean);

function yearsIn(text) {
  const nums = [...text.matchAll(/(\d+(?:\.\d+)?)\s*\+?\s*(?:years?|yrs?)/gi)].map((m) => parseFloat(m[1]));
  return nums.length ? Math.max(...nums) : 0;
}

function hasSkillOld(text, skill) {
  const esc = skill.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`(?<![A-Za-z0-9])${esc}(?![A-Za-z0-9])`, 'i').test(text);
}

function capacityScore(word) {
  const w = word.toLowerCase();
  if (w.startsWith('high')) return 10;
  if (w.startsWith('med')) return 5;
  if (w.startsWith('low')) return 0;
  return 5; // unknown
}

async function getJson(r) {
  const res = await api.asApp().requestJira(r, { headers: { Accept: 'application/json' } });
  if (!res.ok) throw new Error(`Jira API error (HTTP ${res.status})`);
  return res.json();
}

// ---------- Jira reads ----------
async function fetchWorkItem(key) {
  const d = await getJson(route`/rest/api/2/issue/${key}?fields=summary,description`);
  const desc = d.fields.description || '';
  return {
    issueKey: key,
    title: d.fields.summary,
    required: listAfter('Required', desc),
    niceToHave: listAfter('Nice to have', desc),
    requiredYears: yearsIn(lineAfter('Experience', desc)),
  };
}

async function findDirectoryKey() {
  const jql = 'summary ~ "Team skills directory" ORDER BY created DESC';
  const d = await getJson(route`/rest/api/3/search/jql?jql=${jql}&maxResults=1&fields=summary`);
  return d.issues?.[0]?.key;
}

async function fetchProfiles(dirKey) {
  const d = await getJson(route`/rest/api/2/issue/${dirKey}/comment?maxResults=100`);
  return (d.comments || [])
    .map((c) => c.body || '')
    .filter((b) => /^\s*\**Teammate\**\s*:/i.test(b))
    .map((b) => {
      const [first, ...rest] = b.trim().split('\n');
      return { name: first.replace(/^\s*\**Teammate\**\s*:\s*/i, '').trim(), text: rest.join('\n') };
    });
}

// ---------- scoring: "LLM reads, code calculates" ----------
function scoreTeammate(item, p) {
  const matched = item.required.filter((s) => hasSkill(p.text, s));
  const missing = item.required.filter((s) => !hasSkill(p.text, s));
  const nice = item.niceToHave.filter((s) => hasSkill(p.text, s));
  const years = yearsIn(p.text);
  const capacity = lineAfter('Capacity', p.text) || 'unknown';

  const skills = item.required.length ? (60 * matched.length) / item.required.length : 60;
  const exp = item.requiredYears ? 20 * Math.min(1, years / item.requiredYears) : 20;
  const niceS = item.niceToHave.length ? (10 * nice.length) / item.niceToHave.length : 10;
  const cap = capacityScore(capacity);

  return {
    name: p.name,
    total: Math.round(skills + exp + niceS + cap),
    breakdown: { requiredSkills: Math.round(skills), experience: Math.round(exp), niceToHave: Math.round(niceS), capacity: cap },
    matchedRequired: matched,
    missingRequired: missing,
    learningRequired: missing.filter((s) => hasSkillOld(p.text, s)),
    matchedNiceToHave: nice,
    yearsOfExperience: years,
    capacity,
  };
}

// ---------- action handlers ----------
export async function getWorkItem(payload) {
  try {
    const key = itemKey(payload);
    if (!key) return { error: 'No work item key given. Ask the user for it.' };
    return await fetchWorkItem(key);
  } catch (e) {
    console.error(e);
    return { error: e.message };
  }
}

export async function rankTeammates(payload) {
  try {
    const key = itemKey(payload);
    if (!key) return { error: 'No work item key given. Ask the user for it.' };
    const item = await fetchWorkItem(key);
    const dirKey = clean(payload?.directoryKey) || (await findDirectoryKey());
    if (!dirKey) return { error: 'No work item titled "Team skills directory" was found. Ask the user for its key.' };
    const profiles = await fetchProfiles(dirKey);
    if (!profiles.length) return { item, ranking: [], note: `No comments starting with "Teammate:" on ${dirKey}.` };
    const ranking = profiles.map((p) => scoreTeammate(item, p)).sort(byScore);
    return {
      item,
      directory: dirKey,
      formula: 'Required skills 60 + experience 20 + nice-to-have 10 + capacity 10 = 100',
      ranking,
    };
  } catch (e) {
    console.error(e);
    return { error: e.message };
  }
}

export async function postRecommendation(payload) {
  try {
    const key = itemKey(payload);
    if (!key) return { error: 'No work item key given.' };
    const body = `Work Matcher recommendation\n\n${payload.recommendation}\n\n(Suggestion only. The team lead makes the final call.)`;
    const res = await api.asApp().requestJira(route`/rest/api/2/issue/${key}/comment`, {
      method: 'POST',
      headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
      body: JSON.stringify({ body }),
    });
    if (!res.ok) throw new Error(`Could not post comment (HTTP ${res.status})`);
    return { ok: true, message: `Recommendation posted on ${key}.` };
  } catch (e) {
    console.error(e);
    return { error: e.message };
  }
}

// A skill counts only when it is not described as something the person is still learning.
const WEAK_BEFORE = /\b(learning|beginner in|basic(?: knowledge of)?|studying|interested in|familiar with|no experience (?:with|in))\s+$/i;

function hasSkill(text, skill) {
  const esc = skill.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re = new RegExp(`(?<![A-Za-z0-9])${esc}(?![A-Za-z0-9])`, 'gi');
  for (const m of text.matchAll(re)) {
    const before = text.slice(Math.max(0, m.index - 40), m.index);
    if (!WEAK_BEFORE.test(before)) return true;
  }
  return false;
}

// Tie-breaker: total, then required-skills score, then capacity.
function byScore(a, b) {
  return (
    b.total - a.total ||
    b.breakdown.requiredSkills - a.breakdown.requiredSkills ||
    b.breakdown.capacity - a.breakdown.capacity
  );
}
