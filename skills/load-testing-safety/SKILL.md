---
name: load-testing-safety
description: The preconditions, limits, safety stops and interpretation of a load test on a local or ownership-verified target. Use only when the brief includes the load-test scenario, before and during the test.
license: Apache-2.0
metadata:
  author: agentic-site-validator
  version: "1.0"
---

# Load-testing safety

A load test can harm a server. It runs only on targets the user controls, within hard limits ([ADR-0004](../../docs/adr/0004-load-testing-only-on-verified-targets.md)).

## Preconditions, all required

1. The target is local, with local targets enabled, or its origin is verified: the file `https://<origin>/agentic-site-validator-<token>.txt` contains the token, fetched over HTTPS without following redirects, verified within the last 24 hours and checked again right before the test.
2. The user confirmed the summary: target, steps, duration and ceilings.
3. No other agent is running.

If any is missing, refuse and say which.

## Limits

- Only `GET` requests to the verified URL.
- Ramp of 1, 5, 10, 25 and 50 concurrent connections, 10 seconds per step, after a single-connection baseline.
- Hard ceilings of 100 connections and 120 seconds. Configuration can lower them, never raise them.

## Safety stop

Stop at once when a step's error rate exceeds 5%, when its p95 latency exceeds five times the baseline, or when the user cancels. Report the step where it stopped.

## Interpret

- Per step: p50, p95 and p99 latency, throughput, error rate and status distribution.
- The knee: the first step where p95 rises sharply or errors appear.
- Caveats to state: one client machine, whose own CPU or network can be the bottleneck; warm caches; one URL, not the real mix of traffic. The result is an indication, not a capacity guarantee.

## Never

Test an unverified target, raise a ceiling, continue after a stop, run alongside other agents, or send a method other than `GET`.

## References

- [ADR-0004](../../docs/adr/0004-load-testing-only-on-verified-targets.md).
- [autocannon](https://github.com/mcollina/autocannon) (MIT), the load generator.
