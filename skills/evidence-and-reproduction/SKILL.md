---
name: evidence-and-reproduction
description: Defines the evidence each finding needs and how to reproduce, minimize and isolate a defect before assigning confidence. Use when an anomaly appears, before marking a finding confirmed, and when a result could be intermittent, environmental or caused by the tool itself.
license: Proprietary (see LICENSE)
metadata:
  author: agentic-site-validator
  version: "1.0"
---

# Evidence and reproduction

Evidence before claims. A first observation is a hypothesis; a finding is a hypothesis that survived verification.

## Evidence by type

| Evidence | Must include |
|---|---|
| Element | A selector that resolves to exactly one element, its bounding box, the device and viewport. Screenshots are analysed in memory and never kept |
| Request | Method, redacted URL, status or failure reason, timing, size, initiator |
| Console entry | Level, normalized message, source location, count, first and repeated occurrences |
| Metric | Value, unit, how it was measured (lab or field, preset, device), number of runs, median and spread |
| Absence | What was searched, where, and how: "no `meta[name=viewport]` in the document head" |

Link related evidence on the board: the broken image to its failed request, the console error to the click that caused it.

## Static or dynamic

- **Static facts** do not change between loads: markup, attributes, response headers, a missing `lang`. One observation confirms them.
- **Dynamic facts** depend on time, rendering or the network: a broken image, an error after a click, a slow response. They need reproduction.

## Reproducing

1. **Same context:** reload and observe again.
2. **Fresh context:** a new browser context, so cache, cookies and state cannot explain the result.
3. **Another condition** when the finding is about one: another device, engine, pixel ratio or width.

Record the rate, such as "2 of 2 loads" or "1 of 3 loads". Use it for confidence:

| Result | Confidence |
|---|---|
| Static fact, or reproduced every time | `confirmed` |
| Reproduced sometimes, or seen once and consistent with other evidence | `likely`, labeled intermittent when the rate is below 100% |
| Indirect signals only | `possible` |

## Minimizing

Find the smallest condition that shows the defect: the first width where the layout breaks, the one interaction that throws, the single request that fails. A minimal reproduction is what makes a finding actionable.

## Isolating

Before reporting, rule out:

- **the environment:** a bot challenge, a rate limit, a geographic block, a third-party outage;
- **the tool:** a probe that timed out, a context that crashed, a limit of emulation. A tool failure is retried and, if it persists, the area becomes `inconclusive`, never a site defect;
- **the timing:** content still loading within the readiness ladder.

## Steps to reproduce

Write them so that a person with a browser can follow them: the device or viewport, the starting URL, each action in order, what to observe, and the reproduction rate.

## References

- [Verification before completion](https://github.com/obra/superpowers/tree/522986dabe61efd8bee711a6ffe30df679cf6195/skills/verification-before-completion) (obra/superpowers, MIT): "evidence before claims", adapted here to findings.
- [Diagnosing bugs](https://github.com/mattpocock/skills/tree/dc4eb4d7e5e8c7a6720fb10d7823984ad11b49bf/skills/engineering/diagnosing-bugs) (mattpocock/skills, MIT): reproduce, minimize and raise the reproduction rate of intermittent defects.
- [Playwright best practices](https://playwright.dev/docs/best-practices): test isolation and web-first assertions.
