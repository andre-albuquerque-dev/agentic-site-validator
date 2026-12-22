# ADR-0039: The engine's security review before v1.0.0: hostile answers cannot stop the process, Chromium runs in its sandbox, and WebSockets obey the network guard

- **Status:** Accepted
- **Date:** 2026-12-22
- **Builds on:** [ADR-0009](0009-adaptive-scenario-planning.md) (the guards), [ADR-0010](0010-accept-any-public-website.md) (any public website), [ADR-0016](0016-address-pinning-egress-proxy.md) (the egress proxy), [ADR-0024](0024-second-skills-review.md) (a review with `security-audit` before v1.0.0)

## Context

ADR-0024 asks for a security review of the engine before v1.0.0. The attacker is the page being validated: it chooses every header, byte, script and link the engine reads. The other boundary is a page in the user's own browser that calls the local server.

This was a focused source review by the `security-audit` skill's guidance, with local tests against servers written for it. It was not the skill's full audit workflow, had no independent second reviewer, and probed no outside system.

## Findings, all fixed

| Severity | Finding | What a page could do | Fix |
|---|---|---|---|
| Medium | The proxy passed the site's status to Node's `writeHead`, which throws on one below 100 | `HTTP/1.1 099` over plain HTTP raised an uncaught exception and ended the server, with the run in progress | An answer that cannot be written is a failed connection, and no failure in a proxy handler leaves it |
| Medium | Regular expressions took quadratic time on the server's HTML and on text being redacted | 200 KB of `<` held the event loop for 47 s; 60 KB of spaces, 5 s. No deadline or cancel runs meanwhile | HTML is read in one forward pass, and the other patterns are bounded |
| Medium | WebSockets were outside the network guard, which sees only requests | After a click, a page could open a socket and send a message that changes data, as a blocked POST would | A socket opened after the load never reaches its server, and counts as blocked |
| Low | Playwright starts Chromium with `--no-sandbox` by default | Nothing alone; a flaw in Chromium's renderer would have reached the user's account directly | Chromium runs in its sandbox, for the Lighthouse browser too |
| Low | The proxy listened for a tunnel's errors only after resolving the name | A connection reset in that moment could raise an unhandled error | The listener comes first |

An unasked upgrade and an answer cut short used to leave the browser waiting for its own timeout. They now fail at once.

## What held

- **Reaching the private network:** address ranges, addresses embedded in IPv6, redirects, DNS rebinding and address pinning.
- **Load tests:** the ownership file is fetched from the approved address, without redirects, and checked again before the load.
- **The local server:** `Host`, `Origin` and content type checks, UUID report names, and static paths that stay in their folder.
- **Reports:** React and the JUnit writer escape the page's text, links take only `https` addresses, and the HTML export loads nothing.
- **Claude:** its one tool reads only the skills it was given, code validates every answer, and it cannot change a score.

## Decision

- Fix the five findings, each with a regression test.
- **The sandbox is on by default.** A container that cannot give Chromium one sets `ASV_CHROMIUM_SANDBOX=0`, as CI does, where the tests open only the project's own pages. On any other system without one, the run fails and says what to do: turning the sandbox off alone would hide the risk.

## What remains

- A socket the page opened **during** its load stays open, as for any visitor, and the page can send on it after a click. Holding it would mean replacing the page's `WebSocket` before the load, and measuring a page changed by the tool.
- The main document is read whole before its text is measured, so a very large one costs memory.
- WebKit runs as Playwright ships it: it has no sandbox option.
- With `ASV_ALLOW_LOCAL=1` and a run that asks for it, the page can reach the user's network. That is what the option is for.

## Alternatives considered

- **Handling `unhandledRejection` in the server.** It would hide the next fault instead of failing the one connection. Rejected.
- **A regular expression engine without backtracking.** One more dependency, for three patterns. Rejected.

## Consequences

- On Linux systems that restrict unprivileged user namespaces, Chromium needs them allowed. The Docker image of stage 12 has to choose between a seccomp profile and the variable.
- A page whose features depend on a socket opened after the load is seen without it.
