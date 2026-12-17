# ADR-0028: One Claude caller per agent, with a fixed attempt policy, an injected transport and vendored skills locked by hash

- **Status:** Accepted
- **Date:** 2026-12-16
- **Builds on:** [ADR-0002](0002-deterministic-checks-with-optional-llm.md) (Claude is optional), [ADR-0006](0006-agent-skills-format-and-vendoring-policy.md) (skills format and vendoring), [ADR-0014](0014-model-effort-and-token-budget-per-role.md) (model, effort and budget per role)

## Context

Stage 9a builds the base of the Claude layer: the client, the budget, the cost and the vendored skills. ADR-0014 fixes the models, efforts and budgets, but leaves open how a request ends when something goes wrong, how the budget is checked before the token count is known, and how the code is tested without credentials. ADR-0006 asks for a lock file but does not say what its hash covers, and the project's skill rules (Apache-2.0 license, our writing style) do not fit upstream text that must stay unchanged.

## Decision

### The caller

`ClaudeCaller` sends one structured request for one agent and returns an outcome. It never throws, so a Claude problem never fails a run (ADR-0002).

| What happens | What the caller does |
|---|---|
| The budget cannot hold the estimated input plus the whole output limit | Does not send. Outcome `budget`; the findings stay as code produced them, marked "not explained (budget)" |
| `stop_reason: "refusal"` | Stops. Outcome `refused`, with the category; counted in the report |
| `stop_reason: "max_tokens"` | Retries once with an output limit 30% higher, then outcome `truncated` |
| The answer is not JSON, or fails the schema | Retries once on the same model. After the second failure, retries on the role's escalation model (Sonnet 5.5, `medium`) if it has one, otherwise outcome `invalid` |
| The SDK throws (network, after its own retries for 429 and 5xx) | Outcome `error`, with the message |

- **Bounded:** at most three calls per model and two models, so six calls is the ceiling; the budget usually stops it sooner.
- **Escalation is automatic** after two schema failures, because waiting for the lead would cost a lead call to decide what ADR-0014 already decided. A help request from a specialist is the other path: the lead reruns the task with `escalate: true`, which starts on the escalation model. Each escalated call is counted in the report.
- **Every request** sends adaptive thinking, the effort explicitly (the lead's effort comes from its task), a JSON schema in `output_config.format` built from the Zod schema, and the stable prefix as system blocks with the cache breakpoint on the last one. Opus 5.5 and Sonnet 5.5 requests opt into server-side refusal fallbacks (`fallbacks: "default"`); Haiku 5.5 has none.
- **The answer is validated by our own Zod schema**, not only by the API's structured output, so a reply from a fallback model or a schema the API simplified is still checked.

### The budget

`TokenAccount` holds one agent's budget for a run. Every token counts: uncached input, cache reads, cache writes and output. The input of a request is estimated before sending at three characters per token, deliberately pessimistic (English and JSON run closer to four), so the account rarely overspends; the real counts from `usage` replace the estimate once the reply arrives.

### The cost

The price table lives in code (`claude/pricing.ts`) and in ADR-0014. A reply is priced at the model that answered, which differs from the requested model after a server-side fallback. Cache writes use the five-minute cache at 1.25 times the input price. Haiku 5.5's cache read price is taken as 10% of its input price, the usual ratio; stage 9d checks it against a real bill.

### The transport

All code depends on `SendMessage`, a function from request to reply. `anthropicSend` wraps the official SDK (`@anthropic-ai/sdk`, Apache-2.0); tests inject a fake. Every test runs without credentials or network.

### Vendored skills

- **Copied unchanged** at a pinned commit, with the upstream `LICENSE` in each skill folder.
- **`skills/skills-lock.json`** records, per skill, the source repository, the folder, the full 40-character commit, the license and a SHA-256. The hash covers every file's path and content in path order, with line endings normalized to LF, so a checkout that converts them still matches.
- **`npm run check:skills-lock`** runs in `npm run check` and fails when a folder no longer matches. `--write` recomputes the hashes, only after the upstream diff of an update was reviewed.
- **The documentation check** validates vendored skills against the Agent Skills specification only (name, description). Our own rules (Apache-2.0, our style) apply to project skills. A broken link inside vendored text is a warning, since we cannot fix it without breaking the lock.
- **The loader** gives names and descriptions first, the body on demand, and a reference only from the skill's own `references/` folder. A name outside kebab-case, a path outside `references/*.md`, and a link that resolves outside the skill folder are refused. Scripts in a skill are never read or run.

## Consequences

- A run with Claude on costs at most its budgets, and the report can show exactly why a finding has no explanation.
- The escalation rate is visible per agent, so a default model that is too weak shows up in the numbers.
- Updating a vendored skill takes a deliberate step (`--write`) and leaves a hash change in the diff for review.
- The three-characters-per-token estimate wastes a little budget on each call. Stage 9d measures the real ratio and may relax it.

## Alternatives considered

- **The SDK's `messages.parse` with `betaZodOutputFormat`.** It parses and validates in one call, but ties the tests to the SDK's internals and does not give a validation failure as a value to retry on. Rejected: one Zod validation in our code covers both.
- **Counting input tokens with the token-counting endpoint before each call.** Exact, but it doubles the requests and needs credentials in every path. Rejected for the estimate.
- **Hashing only `SKILL.md`.** Simpler, but an edit to a reference file, which agents also load, would go unnoticed. Rejected.
- **Fixing upstream's broken anchor in the copy.** Rejected: the copy would no longer be upstream's, and the lock would hide an edit.
