# ADR-0027: The load test uses Node's HTTP client behind a gate the lead opens before the plan

- **Status:** Accepted
- **Date:** 2026-12-16
- **Builds on:** [ADR-0004](0004-load-testing-only-on-verified-targets.md) (load testing only on verified targets), [ADR-0015](0015-agent-scheduling-by-concurrency-mode.md) (the performance agent runs alone), [ADR-0016](0016-address-pinning-egress-proxy.md) (address pinning)
- **Amends:** the Tooling section of ADR-0004

## Context

Stage 8c builds the load test that ADR-0004 allows: a ramp of concurrent `GET` requests on a local or verified target, with hard ceilings, a safety stop and the user's confirmation. ADR-0004 named autocannon as the load generator. Building it raised questions ADR-0004 does not answer:

- **The generator.** autocannon 9.0.0 (MIT) brings 22 direct dependencies, most of them for its command line (progress bars, tables, colors, form uploads). Its latency report has a p97.5, not the p95 the safety stop needs. It resolves the host itself, so a DNS change between the ownership check and the load could point the load at another server.
- **When the user confirms.** The performance agent has a 120 s time budget per attempt. A confirmation asked inside the agent would spend that budget waiting for a person.
- **Retries.** An agent that runs out of time gets another attempt (ADR-0017). A retried attempt must not load the target a second time.
- **The baseline.** ADR-0004 describes a single-connection baseline and a ramp that starts at one connection: two identical steps.
- **Fast servers.** On a server that answers in 2 ms, the client's own queueing at 50 connections reads as a fivefold slowdown of a server that is still fast.

## Decision

### Generator: Node's own HTTP client

Each step opens its connections with `node:http` or `node:https`, with keep-alive. Every connection sends a `GET`, reads the whole response, and sends the next one until the step's time is up (a closed model, as autocannon's default without pipelining). Each response's latency is kept, so p50, p95 and p99 are exact nearest-rank percentiles. Requests carry the tool's User-Agent tag, follow no redirect and connect only to the addresses the ownership check approved, through the same pinned lookup as the egress proxy (ADR-0016).

The ceiling of 100 connections is well within what Node's client sustains on one machine, so a dedicated generator buys no accuracy here. No dependency is added.

### The gate: verify, then confirm, before the plan

When a run asks for a load test (`loadTest: true`), the lead, after reconnaissance and before the plan:

1. verifies ownership of the page's final origin: every address loopback with local targets allowed, or the ownership file over HTTPS (ADR-0004);
2. asks the user to confirm a summary: URL, how it was verified, steps, step length, total duration and ceilings. A run with nothing to ask the user does not run the test.

Only then does the plan include `performance.load-test`. Each refusal is a step of the lead, with its reason. Waiting for the user costs no agent's budget, and the performance agent's budget grows by the ramp's length plus 15 s, for the second ownership check and the wind-down.

### Runs once per run

The run holds one `LoadTest`. Right before the ramp it checks that the verification is under 24 hours old and verifies ownership again. Its first outcome is kept: a retried attempt receives it and sends nothing.

### The ramp and the safety stop

- The first step of the ramp, one connection, is the baseline: 1, 5, 10, 25 and 50 connections take 50 s, not 60 s.
- A step whose errors exceed 5% stops the test. Errors are responses of 400 or more and connections with no response. Within a step, once 20 requests are in and more than 5% failed, the step ends at once instead of loading a failing server until its time is up.
- A step whose p95 exceeds five times the baseline's stops the test, with the baseline taken as at least 20 ms.
- The step that stops the test is the knee. `performance.load-capacity` is a heuristic: a knee sends it to review with one `possible` finding, never to failed, because one client machine and one URL make the knee a lead, not a capacity figure.

## Alternatives considered

- **autocannon, as ADR-0004 planned.** Proven and efficient, but 22 dependencies for features the tool does not use, a p97.5 instead of a p95, and no address pinning without wrapping its connections. Rejected for the shipped application. Nothing prevents a user from running it by hand.
- **Confirmation inside the agent.** Simpler wiring, but a person's answer would spend the agent's time budget and could end the attempt. Rejected.
- **A separate single-connection baseline.** It measures the same thing as the ramp's first step for 10 s more. Rejected.
- **The p95 rule without a floor.** It stops healthy fast servers on client noise: a futile result. Rejected.

## Consequences

- The load test adds no dependency, and its numbers come from code the project tests against local endpoints that queue, refuse and stay steady.
- A DNS change after the check cannot redirect the load.
- A user who asks for a load test confirms it before the agents start, not at the end of the run.
- A knee below 20 ms × 5 = 100 ms of p95 is not reported, by design.
- The test sends load from the machine that runs the tool: its own CPU or network can be the limit. The report says so.
