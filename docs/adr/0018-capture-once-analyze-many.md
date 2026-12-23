# ADR-0018: Capture each page state once, and let every agent analyze it

- **Status:** Accepted
- **Date:** 2026-12-14
- **Amends:** [ADR-0015](0015-agent-scheduling-by-concurrency-mode.md) (what `shared-load` and `own-context` mean)
- **Amended by:** [ADR-0047](0047-faster-runs-on-the-same-measurements.md): a load's turn ends when its page has settled

## Context

As designed until now, each agent loads the page itself: reconnaissance once, the `shared-load` agents once more, `responsive` once per device, `visual` once per device it checks, and each agent again to confirm a defect. A run would load the same page about twenty times. That causes three problems:

- **The target pays for it.** ADR-0010 promises one page per run and a tool that names itself. Twenty loads in a few minutes look like a scraper to a WAF, and can trigger the bot challenge or the rate limit that the tool then has to report as an obstacle.
- **Agents see different pages.** A/B tests, rotating banners, personalized prices and time-based content change between loads. When `visual` screenshots one hero image and `network` sees the request for another, the lead cannot join them into one incident.
- **Analysis holds browser slots.** Reading a DOM snapshot or a request log needs no live page, but as designed it ran inside an open browser context, so it kept a slot and memory from the agents that do need a page.

## Decision

### 1. Captures

A **capture** is one load of the page under one device profile, recorded once and read by every agent that needs that state. It holds:

- the request log: method, URL, status, type, timing, sizes and headers, within the existing caps on bodies and snippets;
- the console and page errors;
- the DOM after readiness, serialized without form field values, and the accessibility tree;
- layout facts: document and viewport widths, the boxes of interactive elements, images with their natural and rendered sizes, and the navigation's destinations (stage 6c);
- in capture A and the device captures, what the page shows, for `visual`: media that did not load, texts that look like rendering bugs or error messages, cut text, covered controls and prices;
- in captures A and B, what `dom` reads (stage 7): each shown interactive element with the best Playwright locator that finds exactly it, tried with Playwright's own engine and never by changing the page, or why there is none; repeated items, duplicate ids, the head's metadata, the heading outline, whether each JSON-LD block parses, and links to targets the page lacks. B is the reload, so a locator found on both survives one;
- navigation and paint timing, and layout shifts;
- the masked full-page screenshot ([ADR-0013](0013-privacy-rules-for-agents.md)).

Captures live in memory for the run, under a size cap each, and go through redaction before an agent reads them. The report keeps only what findings cite as evidence.

| Capture | Taken by | When | Read by |
|---|---|---|---|
| **A**: desktop | Reconnaissance, from its own load | Always | `console`, `network`, `dom`; the profile |
| **B**: desktop, again | The lead | Only when a candidate defect needs reproducing | The agents that raised the candidates |
| **Device**: one per device profile | The lead, before `responsive` and `visual` start | When the plan includes either of them | `responsive` and `visual` |

- **Reproduction.** `confirmed` still means "it reproduced" (agents/shared.md). A defect seen in capture A and again in capture B is confirmed. One capture B serves every agent's candidates, instead of one reload per agent.
- **Live sessions remain** for what a capture cannot answer: interactive scenarios (open a menu, switch a tab, find the width where an overflow starts) and the performance runs. An agent opens one only for those scenarios, and runs all of its scenarios for a device in the same session.

### 2. Analyzers and drivers

Agent work splits in two:

- **Analyzers** read captures and hold no browser slot. They are pure functions of their input, so a golden test can run them on a stored capture without a browser.
- **Drivers** need a live page and hold a browser slot while they run: interactive scenarios, follow-ups and the performance agent.

The `shared-load` mode now means "analyzes capture A", and `own-context` means "analyzes the device captures and drives live sessions for its interactive scenarios". `exclusive` does not change.

### 3. Politeness toward the target

- **At most two loads of the target page at once** across the run, and at least 250 ms between the start of two loads. A load ends when its page has settled ([ADR-0047](0047-faster-runs-on-the-same-measurements.md)).
- **The site can slow the run down.** A `429` or `503` response to a page load makes the run wait before the next load: the time in `Retry-After`, or 5 s without it, and never more than 30 s. A second one stops new loads: the captures and scenarios not yet run become `inconclusive`, with the reason "the site asked us to slow down".
- **Captures per run:** at most 1 (A) + 1 (B) + 8 (devices) = 10. Live sessions for interactive scenarios add their own loads, under the same limits.

### 4. Obstacles during the run

Every capture runs the obstacle detectors of reconnaissance (bot challenge, login wall, geographic block, rate limit, access denied). A capture that meets one is marked blocked: the checks that depend on it become `inconclusive` with the obstacle as the reason, and never produce findings. After two blocked captures in a row, the run takes no new captures and keeps what it has.

## Alternatives considered

- **Keep one load per agent.** Simple isolation, but the cost to the target and the inconsistent evidence remain. Rejected.
- **Record a full trace and replay it.** A Playwright trace or a HAR with bodies weighs tens of megabytes per load and holds response bodies, which may carry personal data. Rejected; a capture keeps metadata and a redacted snapshot.
- **One desktop capture for everything.** Device emulation changes layout, responsive images and touch targets, so a desktop capture cannot answer the mobile questions. Rejected.

## Consequences

- A run loads the target about half as often, and every agent reasons over the same states, so incidents join more often.
- Golden tests for analyzers run on stored captures, without a browser, which makes them fast and stable.
- The memory held by captures is bounded by their caps; the resource guard counts it ([ADR-0020](0020-resource-aware-admission.md)).
- `AgentContext` gains read access to the run's captures. Stage 4d builds captures, the politeness rules and obstacle detection; the agents of stages 5 to 8 are written as analyzers plus drivers.
