# ADR-0015: Agents are scheduled by concurrency mode, not in groups

- **Status:** Accepted
- **Date:** 2026-12-13
- **Amends:** [ADR-0008](0008-orchestrator-and-evidence-board.md) (dispatch)
- **Amended by:** [ADR-0018](0018-capture-once-analyze-many.md): `shared-load` agents analyze reconnaissance's capture instead of a load of their own, and `own-context` agents share one capture per device

## Context

Stage 3 first dispatched the specialists in three groups that ran one after another: `console`, `network` and `dom`; then `responsive` and `visual`; then `performance`. Agents inside a group ran in parallel, but every group waited for the slowest agent of the previous one. A slow `console` agent kept `responsive` and `visual` idle while slots were free.

Only one constraint is real: `performance` must run alone, because parallel load distorts its measurements. The other agents can share the machine within the [resource limits](../ARCHITECTURE.md).

## Decision

Each planned agent has a **concurrency mode**:

| Mode | Agents | Meaning |
|---|---|---|
| `shared-load` | `console`, `network`, `dom` | Observe the same desktop page load. Dispatched first, so with the default limit of three they start together. |
| `own-context` | `responsive`, `visual` | Use their own browser contexts. Start as soon as a slot frees. |
| `exclusive` | `performance` | Runs alone, after every other agent has finished. |

- **No barriers.** Non-exclusive agents enter one first-in, first-out queue in plan order and start whenever the resource guard frees a slot. The exclusive agent starts once that queue is empty.
- **Order.** Shared-load agents come first. Among the rest, the longest expected task starts first (`responsive`, with one context per device, before `visual`), which shortens the total time.
- **Stable report.** Results are reported in plan order, whatever order agents finish in, so two runs of the same page compare line by line.
- **Claude calls do not hold browser slots** (stage 9). A call to Claude waits on the network, not on memory. An agent releases its browser slot when its checks end and then explains its findings, under a separate limit on concurrent Claude requests (default 4, calibrated in stage 9) that honors `retry-after` on HTTP 429.

### Example

With `console` 30 s, `network` 10 s, `dom` 15 s, `responsive` 40 s, `visual` 20 s and `performance` 30 s, and three slots:

- groups: 30 + 40 + 30 = **100 s**;
- concurrency modes: `responsive` starts at 10 s when `network` ends, `visual` at 15 s when `dom` ends, the queue empties at 50 s, and `performance` ends at **80 s**.

## Alternatives considered

- **Keep the groups.** Simple, but idle slots wait for the slowest agent of each group. Rejected.
- **A dependency graph declared per agent.** More flexible, but no agent depends on another's output; the only constraint is that `performance` runs alone. Rejected as unneeded machinery.
- **Run `performance` first.** Same total time, but the findings most users read first would arrive last. Rejected.

## Consequences

- Total time is never longer than with groups, and shorter whenever agents in a group take different times. A test fails if an own-context agent waits for a slower shared-load agent.
- With a limit below three, the shared-load agents cannot all start together. Stage 4, which builds the browser layer, decides how they share one load in that case.
