# ADR-0014: Model, effort and token budget per role

- **Status:** Accepted, max output per call raised after a truncated answer by [ADR-0017](0017-capacity-escalation-after-limit-failures.md)
- **Date:** 2026-12-13
- **Amends:** [ADR-0002](0002-deterministic-checks-with-optional-llm.md) (model choice)
- **Amended by:** [ADR-0043](0043-design-grade-and-review.md): a ninth role, `designer`, that runs only when the user asks for its review

## Context

ADR-0002 ran every agent on `claude-opus-5-5` and lowered cost only through effort. The agents do very different work:

- The **lead** plans the run, reads the site profile, assigns scenarios and skills, drafts new skills and handles incidents. Its mistakes spread to every other agent.
- The **six specialists** explain findings that deterministic code already detected. Their work is narrow, short and checked against a schema.
- The **judge** writes the verdict and the rating from the evidence board. It must weigh many findings, but every claim must cite a finding ID.

Running specialists on the most capable model spends money where a smaller model is enough. The project's premises are assertiveness, maintainability, verification and token optimization, so each role gets the cheapest model that keeps its output correct, and the choice is measured, not assumed.

## Decision

### Model and effort per role

| Agent | Model | Effort | Max output per call | Token budget per run |
|---|---|---|---|---|
| `lead` | `claude-opus-5-5` | `high` | 12,000 | 90,000 |
| `judge` | `claude-sonnet-5-5` | `medium` | 6,000 | 37,500 |
| specialists (`visual`, `responsive`, `dom`, `console`, `network`, `performance`) | `claude-haiku-5-5` | `low` | 3,000 | 22,500 each |
| `designer`, since [ADR-0043](0043-design-grade-and-review.md) and only when asked | `claude-opus-5-6` | `medium` | 6,000 | 45,000 |

- Prices per million tokens (input / output): Opus 5.5 $4 / $20, Sonnet 5.5 $2 / $10, Haiku 5.5 $0.10 / $0.50.
- Effort is always sent explicitly. Opus 5.5 and Haiku 5.5 default to `medium`, Sonnet 5.5 to `high`, so relying on defaults would change behavior silently.
- Thinking is adaptive on all three models.
- The budget per run counts input plus output tokens. It is a starting value; stage 9 calibrates it with evaluations.
- **Revised on 2026-12-13:** both limits were raised by 50% at the maintainer's request (from 8,000 / 60,000, 4,000 / 25,000 and 2,000 / 15,000), to leave more room before findings go unexplained. Budgets are ceilings, not targets: a run spends only what its findings need.
- **Worst-case cost of one run** with these limits, if every agent used its whole budget: about $0.45 if the tokens were all input and $2.24 if they were all output (lead $0.36 to $1.80, judge $0.08 to $0.38, the six specialists together $0.01 to $0.07). Cache reads lower the input share further. A specialist task escalated to Sonnet 5.5 is billed at Sonnet prices within the same budget, up to $0.23 per specialist.
- Model, effort and budget live in each agent's frontmatter (`claude.model`, `claude.effort`, `claude.max-output-tokens`, `claude.token-budget`), so they can be changed without touching code. The user can override them in the local configuration.

### Effort per lead task

**Added on 2026-12-13.** The lead's work is not uniform, so its effort is set per task (`claude.effort-by-task` in `agents/lead.md`). Each task is its own request, so the effort changes between requests, never inside one:

| Task | Effort | Why |
|---|---|---|
| `plan` | `high` | A planning mistake spreads to every agent |
| `consolidation` | `medium` | Code already grouped the incidents; the lead checks causal order and coverage |
| `directive` | `low` | A small decision covered by the supervision table, while a specialist waits |

Directives are the most frequent lead call, so most lead requests run at `low`. Stage 9 confirms that cache reads stay high across the three effort levels; the report already shows cache use per call.

### Escalation instead of a bigger default

A specialist stays on Haiku unless one of these happens:

1. its output fails schema validation twice in a row;
2. it asks the lead for help on that task.

Then the lead may rerun **that single task** on `claude-sonnet-5-5` with effort `medium`. Escalations count against the specialist's budget and appear in the report, so frequent escalation is visible and becomes a reason to revisit the default.

### Refusals

- Opus 5.5 and Sonnet 5.5 requests opt into the API's server-side refusal fallbacks (`fallbacks: "default"`).
- Haiku 5.5 has no server-side fallback. When a specialist call ends with `stop_reason: "refusal"`, the finding stays as the deterministic check produced it, without the LLM explanation, and the report says so. The run never fails because of a refusal.

### How tokens are saved

In order of impact:

1. **Deterministic first.** Every check is code. Claude is called only when there are findings to explain or an ambiguity the rules cannot resolve. A clean page costs no specialist tokens.
2. **One batched call per agent,** not one call per finding. Findings are grouped and deduplicated before the call.
3. **Small inputs.** Evidence is sent as short, structured snippets (API error snippets are already capped at 300 characters), personal data is redacted first ([ADR-0013](0013-privacy-rules-for-agents.md)), and screenshots are sent only when the user opts in.
4. **Progressive disclosure of skills.** Only skill names and descriptions go in the prompt; a skill's body loads only when the agent needs it ([ADR-0012](0012-lead-managed-skills.md)).
5. **Stable cached prefix.** `agents/shared.md`, the agent definition, the tool list and skill metadata come first and are cached. Per-run data comes after the cache breakpoint.
6. **Concise structured outputs.** Results follow a JSON schema; free text is limited to explanation fields, and code rejects a title over 120 characters, a description over 600 or a recommendation over 400. Uncertainty goes in the `confidence` field, not in hedged wording (`agents/shared.md`).
7. **Hard budgets.** When an agent reaches its budget, its remaining findings stay deterministic and the report marks them as "not explained (budget)".
8. **Visibility.** The report shows tokens, cache hits and cost per agent and per model.

## Alternatives considered

- **Opus 5.5 for every agent, low effort for specialists** (ADR-0002). One model means one cache namespace and the strongest reasoning, but specialists would cost about 40 times more per token for narrow, schema-checked work. Kept as the comparison baseline in stage 9.
- **Haiku 5.5 for every agent.** Cheapest, but the lead's planning and skill drafting affect the whole run, and the judge's verdict is the product's final answer. Rejected.
- **Automatic cascade on every call** (try Haiku, retry on Sonnet, then Opus). More calls, more latency, and caches are per model, so each retry pays the full prompt again. Rejected in favor of the narrow escalation rule above.

## Consequences

- A typical run with findings costs a fraction of the ADR-0002 setup, because the six specialists make up most of the calls.
- Three models must be tested instead of one. Stage 9 adds an evaluation that compares the specialists on Haiku 5.5 against Opus 5.5 at low effort on the fixture site; if Haiku's explanations are measurably worse, the default changes.
- Caches are per model, so each role keeps its own cached prefix. This costs nothing extra, because each agent already had its own prompt.
- Model IDs and prices change over time. They are kept in one place (agent frontmatter plus a price table in code) and checked when dependencies are updated.
