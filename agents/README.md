# Agent definitions

One file per agent, plus [`shared.md`](shared.md) with the rules every agent follows. Each definition is the agent's prompt when Claude is on, and the specification its deterministic code implements when Claude is off. How definitions are composed, and what each agent receives and never receives, is described in [docs/AGENTS.md](../docs/AGENTS.md#configuration).

| File | Agent |
|---|---|
| [`lead.md`](lead.md) | Profiles the page, plans, supervises, manages skills and consolidates |
| [`visual.md`](visual.md) | Visual integrity, and the measures of the design |
| [`responsive.md`](responsive.md) | Responsiveness on the device matrix |
| [`dom.md`](dom.md) | DOM, accessibility, metadata and testability |
| [`console.md`](console.md) | Console errors and warnings |
| [`network.md`](network.md) | Requests, APIs, security headers and privacy signals |
| [`performance.md`](performance.md) | Loading and interaction performance, and gated load tests |
| [`designer.md`](designer.md) | An opinion of the design from images of the page, only when the user asks for it |
| [`judge.md`](judge.md) | Both grades and the verdict |

## Format

YAML frontmatter, then the prompt in Markdown.

| Field | Meaning |
|---|---|
| `id`, `name`, `role`, `area`, `version` | Identity. `version` changes whenever the prompt's behavior changes |
| `claude` | When Claude is on: `model`, `effort`, `thinking`, `max-output-tokens` per call, `token-budget` per run, and for specialists the `escalation` model ([ADR-0014](../docs/adr/0014-model-effort-and-token-budget-per-role.md)) |
| `context` | `own` browser context, the `shared-desktop` load, or `none` |
| `safety-classes` | The safety classes the agent's scenarios may use ([SCENARIOS.md](../docs/SCENARIOS.md#safety-classes)) |
| `scenarios` | The catalog scenarios the agent can run |
| `skills.always`, `skills.when` | Skills always loaded, and skills loaded when a site profile signal matches |
| `budget` | Default limits. The lead's brief can lower them, never raise them |
| `outputs` | The schemas of what the agent returns |

## Changing a definition

Open a pull request that bumps `version`, and update [docs/AGENTS.md](../docs/AGENTS.md) when the agent's behavior changes. Once the engine exists, CI validates every definition (known scenarios, known skills, `privacy-guard` always loaded) and runs the agent's golden tests ([roadmap](../docs/ROADMAP.md), stage 9).
