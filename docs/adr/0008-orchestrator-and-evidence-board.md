# ADR-0008: Agents coordinate through the lead and share an evidence board

- **Status:** Accepted, dispatch amended by [ADR-0015](0015-agent-scheduling-by-concurrency-mode.md)
- **Date:** 2026-12-13

## Context

Eight agents work on the same page, often at the same time. They need two kinds of communication:

- **Coordination:** who runs when, with which budget, and what happens when an agent is blocked or fails.
- **Shared evidence:** one defect often shows up in several areas. A broken image is also a failed request; a console exception may come from an API that returned an error.

Agents that call each other directly create hidden coupling, ordering problems and runs that are hard to reproduce or test. The UI must also show progress live, and the report must explain every step.

## Decision

### Hub and spoke

The lead agent is the only coordinator, following the orchestrator-worker pattern. Specialists never call each other: each one receives a brief from the lead and returns a result to it.

### Evidence board

A run-scoped, append-only store of typed observations, following the blackboard pattern. Any agent can publish observations and read the observations of others: the site profile from reconnaissance, failed requests, console entries, the element inventory, screenshots. Agents use the board to correlate evidence, for example to link a broken image to the failed request for it. They never use it to give each other orders.

### Typed messages on an event bus

Every interaction is a message with a schema, the run ID, the sender, a sequence number and a timestamp.

| Message | From → to | Purpose |
|---|---|---|
| `run.started` | lead → bus | URL, options and budgets |
| `recon.completed` | lead → board | The site profile |
| `plan.created` | lead → bus | Agents, parallel groups, scenarios and budgets, with the reason for each choice |
| `agent.brief` | lead → specialist | Objective, scenarios, techniques, expected output and budget |
| `agent.step` | specialist → bus | A step started or finished: status, attempt and duration |
| `board.observation` | any agent → board | A typed fact that other agents can use |
| `agent.help` | specialist → lead | The agent is blocked and asks for another strategy |
| `lead.directive` | lead → specialist | Retry with another strategy, skip a scenario, or stop |
| `agent.result` | specialist → lead | Status, findings, metrics and coverage |
| `judge.verdict` | judge → lead | Scores, grade, benchmark comparison and top fixes |
| `run.completed` | lead → bus | Where the final report is stored |

- **The event log is the run's history.** The live UI, through Server-Sent Events, and the report's timeline both come from it, so the report records exactly what the user saw live. Messages pass through redaction before they are logged ([ADR-0005](0005-local-first-privacy-and-lgpd.md)).
- **Consolidation.** When the specialists finish, the lead groups findings that share evidence (the same URL, selector or console entry) into one incident with several symptoms. The judge then scores incidents, so one root cause is not counted twice.

## Alternatives considered

- **Agents calling each other directly.** Flexible, but coupled, with ordering problems and runs that are hard to reproduce. Rejected.
- **One agent that does everything.** Simpler, but loses specialization, parallelism and per-area timing. Rejected.
- **An external message broker** such as Redis or NATS. Unnecessary for a local, single-process tool. The in-process bus has the same interface and can be replaced later.

## Consequences

- Each agent can be tested alone: given a brief and a snapshot of the board, it must produce a valid result.
- A run can be reconstructed from its event log.
- The lead is the single point of control, so its logic needs the most tests.
- Agents see each other's work only through the board, so well-defined observation types matter.
