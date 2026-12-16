# ADR-0024: Second skills review: knowledge from marketing, operations and security sources, and one development skill per job

- **Status:** Accepted
- **Date:** 2026-12-16
- **Builds on:** [ADR-0006](0006-agent-skills-format-and-vendoring-policy.md) (vendoring policy) and [ADR-0021](0021-niche-knowledge-as-skills.md) (signals with oracles)

## Context

The maintainer proposed a list of popular skills grouped by role: development, design, marketing, social media and content, finance, operations, legal, and five general skills (Hallmark, Ponytail, Impeccable, Matt Pocock's skills and Cloudflare's security audit). They asked which skills each agent needs, whether an agent of one area needs a skill of another, and for other skills with real adoption. Two constraints frame the answer: runs must stay fast, and results must be easy to understand, since that decides whether people adopt the tool.

The tool's agents observe one public page and report on it ([ADR-0002](0002-deterministic-checks-with-optional-llm.md)). Most of the proposed skills create things: pages, campaigns, contracts, spreadsheets, code. Knowledge enters an agent only as a signal it can measure, with an oracle and a result ([ADR-0021](0021-niche-knowledge-as-skills.md)).

## Decision

### What the agents learn

| Agent | New knowledge | From |
|---|---|---|
| `dom` | `search-visibility`, always: what search engines, AI assistants and link previews read from the page | Marketing (`seo-audit`, `ai-seo`, `schema`) and social media (share previews), rewritten on Google Search Central, RFC 9309 and each crawler's own documentation |
| `visual` | `conversion-blockers`, on store and landing pages only | Marketing (`cro`, `popups`) and design (`ux-copy`) |
| `judge` | `results-communication`, always | Operations (`status-report`) and design (`ux-copy`), rewritten on ISO 24495-1 |
| `network` | An evidence bar in `passive-security-review` | Cloudflare's `security-audit` |

All four are adapted, not vendored: their sources are written to create or edit, and follow none of the status rules of [ADR-0019](0019-check-catalog-and-results-model.md). Every result a heuristic produces is `review`, and a blocked AI crawler is `info`, because blocking it is the owner's choice.

### Areas map onto agents, not onto new agents

Marketing and social media knowledge serves `dom` (search and share previews) and `visual` (blockers); design and operations knowledge serves `visual` and `judge`; security serves `network`. Legal knowledge that a page shows was already in four skills (`privacy-guard`, `privacy-signals`, `ecommerce-quality` and `brazilian-conformance`), so the legal skills add nothing. Finance leaves no signal on a page.

### Cost

Without Claude nothing changes: skills load only with Claude, and the checks they describe are analyzers over the captures a run already takes, with no new page loads. With Claude, `dom` and `judge` carry one more skill description each, and `visual`, the agent closest to its budget, carries `conversion-blockers` only on stores and landing pages.

### One development skill per job

Contributors working with Claude Code use these skills; the tool's agents never load them ([SKILLS.md](../SKILLS.md#development-time)).

| Job | Skill |
|---|---|
| The smallest change that solves a task, and reviews of a change | Ponytail |
| Test first, bug diagnosis, and writing agent definitions and skills | Matt Pocock's skills |
| Building the report UI in stage 11, as app screens inside a `DESIGN.md` locked from the results-model mockup | Hallmark |
| Auditing and polishing that UI before it is published | Impeccable |
| Security review of the local server in stage 11, and of the engine before v1.0.0 | Cloudflare's `security-audit` |
| Facts about a library | The installed version's own types and documentation; Context7, an MCP server, only for a library not yet installed |
| Authoring and evaluating skills in stage 9 | `skill-creator` |
| The proposed MCP server after v1.0.0 | `mcp-builder` |

### Three choices the maintainer delegated

- **The report UI keeps the mockup's direction.** The results-model mockup already sets it, so it is locked in a `DESIGN.md` before the first screen is built, and Hallmark never deals a theme of its own. Hallmark's rules for app screens fit a report people work in: density, tables before cards, four states for every region that loads data (loading, empty, error and full), state in the URL, and figures in tabular numerals. Impeccable then audits accessibility, performance and responsiveness, and polishes the result before release. `frontend-design` leaves the workflow, since Hallmark covers its job.
- **The MCP server stays on the roadmap, after v1.0.0.** Developers already work inside coding assistants, so a tool those assistants can call widens adoption. It comes after the command-line interface and shares its entry point, keeps the same URL intake and guards, and marks page text in its answers as untrusted data, since its caller is a model ([shared instructions](../../agents/shared.md)). It gets its own ADR before it is built.
- **Library facts come from the installed version.** The project pins exact versions, so a package's own types and documentation are the version-exact source, read locally and only as far as a task needs. Context7 remains an option for a library not yet installed, and needs no setup until then.

### Rejected

- **The whole Superpowers plugin.** Three of its skills are already adapted. Installed, it overlaps Ponytail and Matt Pocock's skills and adds instructions to every session.
- **claude-mem.** It runs a local worker and records prompts and tool results. The handoff file and Claude Code's file memory already carry context between sessions, without a background service on a machine that is often loaded.
- **The finance, legal, operations, content and design-creation skills,** each listed with its reason in [SKILLS.md](../SKILLS.md#evaluated-and-rejected).

## Alternatives considered

- **New agents for marketing, content or law.** Each would load the page again, or read what another agent already reads. Rejected: the knowledge goes to the agent that owns the signal.
- **Vendoring the marketing skills as they are.** They advise owners on changing pages, running experiments and writing copy, and would turn taste into findings. Rejected for runtime.
- **Installing every proposed development skill.** Overlapping skills compete for the same task and cost tokens in every session. Rejected: one skill per job.

## Consequences

- Reports gain search and AI visibility, conversion blockers on stores and landing pages, and a verdict written for the people who act on it.
- The project has forty skills, each used by an agent, as the docs check requires.
- Stage 7 implements the `dom.seo` checks that `search-visibility` describes, and stage 11 follows `results-communication` for the order and wording of the report.
