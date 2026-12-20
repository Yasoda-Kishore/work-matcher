# Work Matcher – who should pick up this work item?

**Work Matcher** is a Forge app with a **Rovo agent** for Jira. Open any work item, pick *Work Matcher* from the **Agents** button, and it recommends which teammate is the best fit to pick it up, with a **transparent score out of 100** and a clear explanation of every gap.

Built for **Atlassian Codegeist 2026** (category: Apps for Software Teams · bonus: Best Agents – Rovo).

## The problem

Team leads assign work from memory. The person who "usually does this" gets overloaded, people who are ready to grow are overlooked, and nobody can explain *why* a task went to someone. Generic AI chat makes it worse: it gives confident answers with numbers it invented.

## How Work Matcher solves it

**"The LLM reads, the code calculates."**

- The **Rovo agent** understands the request, finds the work item from context and explains the result in plain language.
- **Deterministic Forge functions** read the work item and the team's skills profiles from Jira and compute the score. The agent uses only the numbers the action returns, so the ranking is reproducible and auditable.

### Scoring formula (100 points)

| Part | Points | How |
|---|---|---|
| Required skills | 60 | share of `Required:` skills found in the teammate's profile |
| Experience | 20 | profile years ÷ `Experience:` years (capped at 1) |
| Nice-to-have | 10 | share of `Nice to have:` skills found |
| Capacity | 10 | `Capacity:` high = 10, medium = 5, low = 0 |

A skill only counts if it is not described as something the person is still *learning* ("learning Python", "basic knowledge of SQL", "interested in Docker"). Those are reported separately as `learningRequired`, so the agent can say who could grow into the task. Ties are broken by required-skills score, then capacity.

## How to use it

1. **Create a Team skills directory**: one Jira work item titled `Team skills directory`. Add one comment per teammate:
```
Teammate: Anna Lind
Data engineer with 3 years of experience. Daily work in Python, Pandas and SQL.
Built forecasting models with scikit-learn (Machine Learning). Power BI, Docker, Azure.
Capacity: medium
```
2. **Describe the work item** with requirement lines in its description:
```
Required: Python, SQL, Machine Learning, Pandas
Nice to have: Docker, Azure, Power BI
Experience: 2 years
```
3. Open the work item → **Agents** → **Work Matcher**, or ask Rovo Chat: *"Who should pick up PLAT-33511?"*
4. Review the ranked table and explanation. Say *"yes, post it"* and the agent posts the recommendation as a comment (Rovo asks you to confirm first).

The team lead always makes the final call. Work Matcher is decision support.

## Forge modules

| Module | Key | Purpose |
|---|---|---|
| `rovo:agent` | `rovo-agent` | Work Matcher agent (prompt, conversation starters) |
| `action` | `get-work-item` | Reads requirements from a work item (GET) |
| `action` | `rank-teammates` | Scores and ranks all teammate profiles (GET) |
| `action` | `post-recommendation` | Posts the recommendation as a comment (CREATE, user-confirmed) |
| `function` | `workmatch.*` | Node.js handlers using `@forge/api` and the Jira REST API |

Scopes: `read:jira-work`, `write:jira-work`. No external egress: everything runs on Atlassian.

## Run it yourself

```bash
npm install -g @forge/cli
forge login
npm install
forge register   # gives the app your own app ID
forge deploy
forge install    # choose Jira and your site
```

## Background

The scoring approach comes from my earlier project [JobMatch SE](https://github.com/Yasoda-Kishore/jobmatch-se), where an LLM extracts structure and plain code computes the fit. Work Matcher was built on Forge during the Codegeist 2026 submission period.

## Roadmap

- Read real workload from Jira (open assigned work items) instead of a self-declared `Capacity:` line
- Teammate profiles from Confluence pages and Atlassian Teams
- Teamwork Graph signals (past work on similar items)
- Expose `rank-teammates` as a reusable `rovo:skill` and via MCP

## License

MIT – see [LICENSE](LICENSE). Privacy: [PRIVACY.md](PRIVACY.md) · Terms: [TERMS.md](TERMS.md)
