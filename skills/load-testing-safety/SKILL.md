---
name: load-testing-safety
description: The preconditions, limits, safety stops and interpretation of a load test on a local or ownership-verified target. Use only when the brief includes the load-test scenario, before and during the test.
license: Proprietary (see LICENSE)
metadata:
  author: agentic-site-validator
  version: "1.1"
---

# Load-testing safety

A load test can harm a server. It runs only on targets the user controls, within hard limits ([ADR-0004](../../docs/adr/0004-load-testing-only-on-verified-targets.md)).

## Preconditions, all required

1. The target is local, with local targets enabled, or its origin is verified: the file `https://<origin>/agentic-site-validator-<token>.txt` contains the token, fetched over HTTPS without following redirects, verified within the last 24 hours and checked again right before the test.
2. The user confirmed the summary: target, steps, duration and ceilings.
3. No other agent is running.

If any is missing, refuse and say which.

## Limits

- Only `GET` requests to the verified URL, connected to the addresses the ownership check approved.
- Ramp of 1, 5, 10, 25 and 50 concurrent connections, 10 seconds per step. The first step, a single connection, is the baseline ([ADR-0027](../../docs/adr/0027-load-generator-and-gate.md)).
- Hard ceilings of 100 connections and 120 seconds. Configuration can lower them, never raise them.
- Once per run: a retried attempt never sends the load again.

## Safety stop

Stop at once when a step's error rate exceeds 5% (responses of 400 or more and connections with no response, checked after every response once 20 are in), when its p95 latency exceeds five times the baseline's, taken as at least 20 ms, or when the user cancels. Report the step where it stopped.

## Interpret

- Per step: p50, p95 and p99 latency, throughput, error rate and status distribution.
- The knee: the step that stopped the ramp. It sends the check to review, never to failed.
- Caveats to state: one client machine, whose own CPU or network can be the bottleneck; warm caches; one URL, not the real mix of traffic. The result is an indication, not a capacity guarantee.

## Never

Test an unverified target, raise a ceiling, continue after a stop, run alongside other agents, or send a method other than `GET`.

## References

- [ADR-0004](../../docs/adr/0004-load-testing-only-on-verified-targets.md).
- [ADR-0027](../../docs/adr/0027-load-generator-and-gate.md): Node's own HTTP client as the load generator, the gate before the plan, and the 20 ms floor.
