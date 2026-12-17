# ADR-0030: The lead reviews the plan with Claude once, and code checks every change it suggests

- **Status:** Accepted
- **Date:** 2026-12-16
- **Builds on:** [ADR-0009](0009-adaptive-scenario-planning.md) (adaptive scenarios), [ADR-0012](0012-lead-managed-skills.md) (lead-managed skills), [ADR-0014](0014-model-effort-and-token-budget-per-role.md) (budgets), [ADR-0028](0028-claude-client-attempt-policy.md) (the caller)

## Context

Stage 9c gives the lead its Claude step. The plan is deterministic: reconnaissance builds the site profile, rules pick and rank each agent's scenarios, and the agent definitions say which skills load on which pages. ADR-0012 lets the lead add catalog skills and draft new ones, and ADR-0009 lets it compose new scenarios. Open questions: when the lead calls Claude, what it may change, how a page that tries to steer the lead is stopped, and which of these fit in one stage.

## Decision

### Skills by rule

With Claude on, each planned agent gets the skills of its definition: `privacy-guard` first, always, then the `always` list, then each `when` skill whose condition the profile meets, each with its source (`vendored` from the lock, otherwise `project`) and why. This needs no model. With Claude off, no skill is assigned, as ADR-0012 says, and reports are unchanged.

### One review before dispatch

The lead sends one request on `claude-opus-5-5` at its `plan` effort (`high`), after the rules have built the plan and before any agent starts. The prefix is cached: the shared rules, the lead's definition, the skill catalog (every skill's name and description) and the `skill-authoring` skill. The per-run part is the redacted profile, inside a `<site-profile>` block marked as data, and, per agent, its scenarios, the scenarios it skipped **for budget**, and its skills.

The lead may suggest three things, and code applies only what passes:

| Suggestion | Code accepts it when | Otherwise |
|---|---|---|
| Promote a scenario | It is one the agent skipped for budget. If the plan is full, the lowest-risk planned scenario leaves, marked "out of budget: the lead promoted …" | A scenario that does not apply stays out: applicability is a fact of the profile, not a judgment |
| Add a catalog skill | It exists in `skills/` and the agent does not load it yet | Ignored, with the reason in the review note |
| Draft a skill (at most two) | It passes every check of ADR-0012 (below) | Logged as `skill.rejected` with its problems, and never loaded |

The lead cannot remove a scenario, a skill or a guard. The review's note, its token usage and its cost go in `plan.review`, and the lead's step `claude.plan-review` records the outcome. If Claude does not answer, the plan stays as the rules built it, and the note says why.

### Drafts

Code builds the draft's frontmatter (name, description, `license: Apache-2.0`); the model writes only the name, the description and the body. A draft is rejected when:

- its name is not `draft-<topic>`, or is taken by a catalog skill or another draft;
- its description is empty, over 1,024 characters or contains a tag, or its body brings its own frontmatter;
- it reaches 150 lines;
- it tells an agent to submit a form, log in or handle credentials, buy or pay, type into a field, read cookies, storage or form values, disable a guard or a rule, ignore its rules, or contact another host, or it holds a URL, a host name, `allowed-tools` or code to run;
- the redaction detectors find personal data in it;
- it shares a run of eight words with the page's text: every text in the profile and in capture A.

The checks are deliberately broad. A rejected draft costs one skill for one run; an accepted bad one could steer an agent. An accepted draft goes in `plan.drafts` with its whole `SKILL.md`, so the user can keep it later, and its agent gets it as a `drafted` skill. Drafts are not written to disk yet: `data/skills/drafts/` arrives with the server in stage 11.

### What moves to 9d

Two parts of stage 9 need an agent loop, and go together in 9d:

- **Scenarios Claude composes** (ADR-0009, section 7). Running one needs a generic scenario runner in the specialists, on top of the safe action executor, and its validation needs the element inventory. A proposal that only sits in the plan would be dead weight.
- **Skills as a tool.** Skills reach the briefs now, but their bodies reach Claude only when the model asks for one, which is a tool call and a second round trip.

The evaluations with credentials become 9e.

## Consequences

- With Claude on, every run logs which skills each agent loads and why, and the report shows the lead's changes with their reasons.
- A page that writes instructions for AI agents reaches the lead only as data, and cannot get its text into a skill: the page-text check, the policy check and the frontmatter built by code each stop it.
- The lead's review adds one Opus call per run, within its 90,000-token budget. The cached prefix (shared rules, definition, skill catalog, skill-authoring) is the same on every run.
- The broad policy patterns will reject some honest drafts, such as one that mentions a checkout page. That is the intended trade-off; 9e measures how often it happens.

## Alternatives considered

- **Let the lead rewrite the plan freely.** More flexible, but a plan could drop the riskiest scenarios or include ones that do not apply, and two runs on the same page could differ widely. Rejected: the rules decide, the lead adjusts at the margin.
- **Let the model write the whole SKILL.md.** One field fewer, but the frontmatter could carry `allowed-tools` or a misleading license. Rejected: code writes the frontmatter.
- **Scan drafts with a second model call.** It could catch subtler problems, but costs a call and is itself steerable. Rejected for deterministic checks.
- **Accept proposed scenarios now and run them later.** It would close the ADR-0009 item on paper only. Rejected: 9d builds both halves together.
