# ADR-0022: Agents confirm, scope and ask for help by kind

- **Status:** Accepted
- **Date:** 2026-12-15
- **Builds on:** [ADR-0017](0017-capacity-escalation-after-limit-failures.md) (capacity escalation), [ADR-0018](0018-capture-once-analyze-many.md) (captures), [ADR-0019](0019-check-catalog-and-results-model.md) (checks and confidence)

## Context

The agent instructions already asked for initiative: confirm a defect on a second load, scope it, and publish what others can use. The runtime did not support it:

- **Help ignored what blocked the agent.** The supervisor answered every request with the same two strategies in turn, whatever the blocker, counted per agent for the whole run, and could offer a strategy on the last attempt, when nothing could use it. A request on that attempt ended as "retry budget exhausted", which hid the real reason. It never produced `skip-scenario` or `accept-partial`, although the contract had them, so one dead end cost the agent all its scenarios.
- **The follow-up budget was not enforced.** `Budget.maxFollowUps` existed, but nothing counted follow-ups or recorded them.
- **Confirmation had no shared code.** Every analyzer would have had to write its own second-load logic.

## Decision

1. **A request for help names its kind and its scenario.** `HelpRequest.kind` is one of `overlay`, `unsettled`, `detached`, `repeated-failure`, `blocked`, `budget` or `other`. The runner adds the attempts left and the checks already reported.
2. **The supervisor follows the lead's table** ([agents/lead.md](../../agents/lead.md), Supervise). Each kind has its ladder of strategies. Each strategy is offered once per agent and scenario, and only when an attempt is left to use it. A site that blocked or slowed the run is never retried. When the ladder runs out, the supervisor loses as little as it can: it skips the scenario, or keeps the partial result, or marks the agent inconclusive.
3. **Follow-ups are counted.** `AgentContext.followUp(what)` spends one follow-up of the budget for the whole run of the agent, across attempts, and records a `follow-up` step. When none is left, it returns false and records why.
4. **Confirmation by reproduction is one function.** `confirmByReproduction` analyzes capture B when a check found defects, at the cost of one follow-up. A finding seen on both loads becomes `confirmed`. One seen once stays `possible` and says that it comes and goes. The check's confidence is `confirmed`, `likely` or `possible` by how many of its findings reproduced. Without capture B, the first analysis stands unchanged.

## Consequences

- An agent that asks for help gets an answer that fits its blocker, and a dead end costs one scenario.
- Confidence comes from reproduction in code, not from each agent's discipline, and the report shows which defects come and go.
- Capture B is taken only when a check found something. A clean page costs no second load, which keeps the run polite to the target.
- Findings match across loads by title. An error message that carries a value that changes on every load, such as a timestamp, reads as one that comes and goes. That errs toward `possible`, the safe side.

## Alternatives considered

- **Parse the reason text for the kind.** Rejected: fragile, and the agent already knows what blocked it.
- **Confirm every check on capture B.** Rejected: it would double the load on every target to confirm passes, which need no confirmation.
