# ADR-0017: Capacity grows by 30% after a failure caused by a limit

- **Status:** Accepted
- **Date:** 2026-12-14
- **Amends:** [ADR-0010](0010-accept-any-public-website.md) (navigation timeout), [ADR-0014](0014-model-effort-and-token-budget-per-role.md) (max output per call)
- **Amended by:** [ADR-0042](0042-every-failure-lowers-the-grade.md): past the memory ceiling an agent waits for the others to end, instead of ending `inconclusive`; [ADR-0047](0047-faster-runs-on-the-same-measurements.md): a second attempt keeps what the first one finished

## Context

Limits keep a run bounded and protect the user's machine: time budgets, the navigation timeout, the memory ceiling, and Claude's max output per call. A fixed limit also turns a slow but working site, or a busy machine, into an `inconclusive` result that a little more room would have avoided. Until now an agent that ran out of time was not retried, because its time budget covered all of its attempts.

The maintainer asked that when a step fails or an agent stops responding because it reached a limit, the next try gets 30% more capacity.

## Decision

### What grows

After a failure caused by a limit, the next try gets that limit raised by 30% over the previous try. The increase compounds: ×1.3 on the second try, ×1.69 on the third. The tries are the ones the budget already allows, so a limit grows only a few times.

| Limit | Default | Failure that raises it | Tries |
|---|---|---|---|
| Agent time budget, now per attempt | 60 s (performance: 120 s) | The attempt runs out of time | The agent's `maxAttempts`: 3 (performance: 2) |
| Browser waits: navigation timeout, network quiet, DOM stability, screens scrolled for lazy content | 30 s, 5 s, 3 s, 20 screens | They grow with the agent's time budget | As above |
| Reconnaissance time budget | 60 s | Reconnaissance runs out of time | 2 |
| Memory ceiling | 1.5 GiB | Memory is above the ceiling when an agent starts | At most 2 raises per run |
| Claude max output per call | [ADR-0014](0014-model-effort-and-token-budget-per-role.md) table | A call ends with `stop_reason: "max_tokens"` | 1 more call, from stage 9 |

- **Browser waits** follow the attempt: an agent's context carries how many times its time budget grew, and `escalateReadiness` scales the waits by the same factor. The definitions of quiet and stable (500 ms without a request, 300 ms without a mutation) do not change.
- **Memory** grows only when the operating system reports enough free memory to cover the increase and still keep 1 GiB free. Otherwise the agent ends `inconclusive`, as before.
- **Tokens:** the larger call still counts against the agent's token budget per run, so the budget, not the escalation, bounds the cost.

### What does not grow

- **Concurrency.** When the machine is the bottleneck, more agents or browser contexts in parallel slow every one of them down. Parallel limits stay fixed.
- **Caps that protect the user's disk and memory:** screenshot height, request body sizes, response snippets, elements analyzed. Reaching one of them is recorded in coverage, not a failure.
- **Retries and follow-ups.** Escalation happens inside the tries the budget already allows.
- **A broken contract** is a bug, and it is still not retried.

### Visible and bounded

- Every raise is a step with the old and new values: `capacity.time` (inconclusive, on the attempt that ran out) or `capacity.memory` (passed). Reconnaissance records its step as the lead's. The report shows why a run took longer.
- When the last try runs out too, the result is `inconclusive` with every budget tried: `time budget exhausted on the last attempt (budgets: 60 s, 78 s, 101.4 s)`.
- **Worst case:** an agent that never answers is `inconclusive` after 60 + 78 + 101.4 = 239.4 s plus backoff, instead of 60 s. The performance agent takes 120 + 156 = 276 s, and reconnaissance 60 + 78 = 138 s before the run fails. A hung agent holds its slot for that long, so the run ends later. The lead can set a lower `maxAttempts` for a run with a deadline.

## Alternatives considered

- **Raise every limit by 30% for every run.** Every run pays for the slowest site, and an agent that never answers still ends the same way, only later. Rejected.
- **Retry with the same limit.** A site that needs 70 s fails the same way on every try. Rejected.
- **Double the limit on each try.** The worst case for one agent would be 60 + 120 + 240 = 420 s. The maintainer chose 30%, which keeps it under 4 minutes.
- **Raise concurrency as well.** Rejected, see above.

## Consequences

- A slow but working site, or a busy machine, gets a verdict more often instead of `inconclusive`.
- A brief's time budget is per attempt, not for all attempts.
- The agents of stage 4 pass their escalation level to the browser waits, and stage 9 implements the token escalation together with the Claude calls.
