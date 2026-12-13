# ADR-0012: The lead assigns skills, and can draft new ones

- **Status:** Accepted
- **Date:** 2026-12-13
- **Extends:** [ADR-0006](0006-agent-skills-format-and-vendoring-policy.md) (skills) and [ADR-0008](0008-orchestrator-and-evidence-board.md) (messages)

## Context

Each agent definition lists the skills the agent loads. Sites vary: a store needs knowledge about prices and product cards, a site in Portuguese needs knowledge about locale formats, and a page with an unusual widget may need knowledge that no skill covers. The maintainer asked that the lead agent add skills to other agents when it finds them pertinent, and create skills for other agents according to the demands of each site.

Skills end up in model prompts. Skills written during a run, from information about a third-party page, are a quality risk and a prompt-injection risk.

## Decision

### Three sources of skills

| Source | Location | Written by | Used in |
|---|---|---|---|
| Vendored and project skills | `skills/` in the repository | Upstream authors or the project, through reviewed pull requests | Every run |
| Local skills | `data/skills/local/`, ignored by Git | The user, by keeping a draft | Future runs on that machine |
| Drafts | `data/skills/drafts/<run-id>/`, ignored by Git | The lead, during a run | Only the run that created them |

`data/` is the same local folder that holds reports ([ADR-0005](0005-local-first-privacy-and-lgpd.md)).

### Assigning skills

- Each agent definition in `agents/` lists the skills the agent always loads and conditional skills keyed by signals of the site profile, such as `feature:search` or `page-type:product`.
- Skills are loaded only when Claude is on: they shape how agents reason. Without Claude, the deterministic checks implement the same rules and no skill is loaded.
- The conditional skills are assigned by evaluating those rules against the site profile, which needs no model.
- With Claude, the lead may also give an agent any other catalog skill whose description fits the page, and must record why.
- When a specialist asks for help, the lead's `lead.directive` may name skills to load before the retry.
- `privacy-guard` is always loaded and cannot be removed.
- Every assignment is logged as `skill.assigned`, with the agent, the skill, its source and the reason. The report shows which skills each agent used.

### Drafting new skills (Claude only)

The lead may draft a skill when it identifies a gap: a feature in the site profile that no skill covers, or repeated `agent.help` messages that no skill addresses. It follows the `skill-authoring` skill. A draft:

- is a single `SKILL.md`, without scripts, assets or `allowed-tools`;
- is named `draft-<topic>` and targets one agent;
- holds general knowledge, meaning what to look for and how to judge it, never text, URLs or data copied from the page;
- has fewer than 150 lines.

### Validation before use

Deterministic code validates every draft before any agent loads it:

1. The frontmatter conforms to the [Agent Skills specification](https://agentskills.io/specification).
2. The draft is within the size limit.
3. **Policy check:** no instruction to type outside search fields, submit forms, log in, buy, read cookie or form values, disable a guard, contact other hosts or ignore other rules, and no URLs.
4. **Privacy check:** the redaction detectors find nothing ([ADR-0013](0013-privacy-rules-for-agents.md)).
5. **Page-text check:** no run of eight or more consecutive words is shared with the page's visible text. This keeps page content, and any instructions hidden in it, out of skills.

A draft that passes is logged as `skill.drafted`. A draft that fails is logged as `skill.rejected`, with the reason, and is never loaded.

### Knowledge, never permissions

A skill changes what an agent looks for and how it explains what it finds. It cannot change tools, actions, guards, budgets or redaction, which are enforced in code ([ADR-0006](0006-agent-skills-format-and-vendoring-policy.md)). A draft that tries is rejected, and if one slipped through, it still could not act on it.

### Use and promotion

- A draft is used only in its run and only by its target agent. Findings that depend on it are labeled in the report.
- At most two drafts per run. Their token usage is counted with the lead's.
- The report shows each draft with the reason it was written. The user can discard it, keep it as a local skill, or propose it to the project in a pull request, where it is reviewed like any other skill.
- The lead never writes into `skills/`.

### New messages

| Message | From → to | Carries |
|---|---|---|
| `skill.assigned` | lead → event log | Agent, skill, source and reason |
| `skill.drafted` | lead → event log | Draft name, target agent, reason and validation result |
| `skill.rejected` | lead → event log | Draft name and the checks it failed |

## Alternatives considered

- **Fixed skills only.** Predictable, but blind to what each site needs. Kept as the default behavior without Claude.
- **Letting the lead download skills from the internet.** Unreviewed third-party text would reach prompts during a run, against [ADR-0006](0006-agent-skills-format-and-vendoring-policy.md). Rejected.
- **Promoting drafts automatically when they work.** One run is not evidence of quality, and a malicious page could try to persist instructions. Rejected: a person always decides.

## Consequences

- Agents adapt their knowledge to each site, and every change is visible in the report.
- Drafting costs tokens and time, so it is capped and only happens with Claude.
- New tests: the assignment rules for each fixture page type; a draft with forbidden instructions is rejected; a fixture page with injected instructions does not produce a draft that copies them.
