# ADR-0004: Load testing only on verified targets

- **Status:** Accepted
- **Date:** 2026-12-13

## Context

The `performance` agent measures how a page behaves under stress. Sending load to a site you do not control can degrade it for real users. That is a denial-of-service attack, it breaches most terms of service, and it can be unlawful. The tool accepts any public URL, so it needs a rule that separates measuring a page from loading someone else's server.

## Decision

### Passive measurements on any public page

Lighthouse and `web-vitals` measurements are always allowed. Each run loads the page a handful of times, comparable to a few visits, and sends a `User-Agent` that names the tool, so site owners can recognize it in their logs.

### Load tests only on targets the user controls

Load testing is off by default. It is offered only when one of these is true:

1. **Local target.** The URL resolves to a loopback address, and the user has explicitly allowed local targets.
2. **Verified origin.** The user proves control of the exact origin (scheme, host and port):
   1. The app generates a random 128-bit token for that origin.
   2. The user publishes a file at `https://<origin>/agentic-site-validator-<token>.txt` whose content is the token.
   3. The app fetches it over HTTPS without following redirects, and accepts it only if the content matches.
   4. A verification is valid for 24 hours and is checked again right before each test.

### Limits on every load test

- Only `GET` requests to the verified URL.
- Default ramp: 1, 5, 10, 25 and 50 concurrent connections, 10 seconds per step.
- Hard ceilings of 100 connections and 120 seconds per test. Configuration can lower them, never raise them.
- **Safety stop:** the test ends early when a step's error rate exceeds 5% or its p95 latency exceeds five times the single-connection baseline. The report shows the step where the target degraded.
- The user confirms a summary before the test starts (target, steps, duration and ceilings), and can cancel at any time.
- The report records how the target was verified, when, the parameters used and why the test stopped.

### Tooling

[autocannon](https://github.com/mcollina/autocannon) (MIT) generates the load. k6 was not chosen because its AGPL-3.0 license is not accepted in the shipped application.

> Amended by [ADR-0027](0027-load-generator-and-gate.md): Node's own HTTP client generates the load, the ramp's first step is the baseline, and the lead verifies and asks the user before the plan.

## Alternatives considered

- **A verification file under `/.well-known/`.** [RFC 8615](https://www.rfc-editor.org/rfc/rfc8615) requires new well-known URIs to be registered with IANA. A file at the root, with the token in its name, follows the pattern of Google Search Console's HTML file verification and needs no registration.
- **A confirmation checkbox only.** It does not prove control of the target. Rejected.
- **No load testing.** Safe, but drops a requested capability that is legitimate on one's own sites. Rejected.

## Consequences

- The tool cannot be used to stress third-party sites. This is intended.
- Local development servers, the main use case, need no verification beyond allowing local targets.
- Owners of remote sites take one extra step, once a day.
