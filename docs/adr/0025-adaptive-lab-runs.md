# ADR-0025: Lighthouse runs in its own browser through the egress proxy, one to three times per preset

- **Status:** Accepted
- **Date:** 2026-12-16
- **Builds on:** [ADR-0004](0004-load-testing-only-on-verified-targets.md) (the tool's tag), [ADR-0016](0016-address-pinning-egress-proxy.md) (egress proxy), [ADR-0018](0018-capture-once-analyze-many.md) (loads of the target), [ADR-0020](0020-resource-aware-admission.md) (the exclusive phase)
- **Amended by:** [ADR-0042](0042-every-failure-lowers-the-grade.md): a run waits up to 30 seconds for the page to load, and one that waited that long is not repeated

## Context

The performance agent measures the page in the lab with Lighthouse, on the mobile and desktop presets. `lab-measurement-method` asks for the median of several runs, because one run varies. Three runs on each preset is the usual advice, but each run takes 5 to 10 seconds and loads the page once more. Most pages are clearly fast or clearly slow, and three runs would not change their verdict.

Lighthouse drives a whole browser through its debugging port: it sets the emulation and the throttling, and clears the cache. Every request it makes must still go through the egress proxy, which pins addresses and refuses private ones, and must carry the tool's tag.

## Decision

### 1. Lighthouse 13.8, in a browser of its own

- **The dependency:** `lighthouse` at exactly 13.8.0, under Apache-2.0. It adds 64 packages and 21 MB, all with licenses the license check accepts, and it shares the axe-core 4.14.1 the dom agent already uses.
- **The browser:** Playwright's full Chromium build, launched once per run when the performance agent first needs it, with a debugging port on a free local port. It uses the pool's egress proxy like every capture, so address pinning and the private-address guard apply to Lighthouse's requests too. The capture browsers are never shared with it.
- **The User-Agent:** Lighthouse's own string for the preset, which names Lighthouse, followed by the tool's tag. It is never replaced by a browser's ordinary User-Agent.
- **Throttling:** Lighthouse's default simulated throttling. It computes the throttled timings from one fast load, so a run does not wait on a slowed network. Every result keeps the machine's `benchmarkIndex`.
- **What is skipped:** the back/forward cache audit. It navigates away and back, so a page that cannot be restored loads a second time, and the agent does not use the audit.

### 2. Each run is a load of the target

A run goes through the same politeness rules as a capture ([ADR-0018](0018-capture-once-analyze-many.md)): it is counted, spaced and limited in parallel. When Lighthouse reports that the server refused the document, such as with a 429, the status slows the next loads down and stops new ones at the second refusal, as for any other load.

### 3. One to three runs per preset

| Runs so far | Another run when |
|---|---|
| One, finished | A metric is not passing, or is within 10% of one of its threshold's limits |
| Two, finished | The two runs put a metric in different bands: passed, review or failed |
| None finished | The first run failed: one retry |
| Three | Never |

- Each preset is judged on its own, by the median of its runs, and never averaged with the other.
- The run whose LCP is nearest the median describes the page: its LCP element, its subparts, the chain it waits on and the savings Lighthouse estimates.
- A finding is confirmed when every run shows it, with two runs or more. A single run's findings stay possible.
- Only fixes Lighthouse estimates to save 100 ms or more, or 0.05 of layout shift, are reported. Audits that restate a metric are left to that metric's check, and an older audit that repeats an insight's estimate is left out.

## Alternatives considered

- **Always three runs.** Simpler, but a fast page would take six runs instead of two: about 30 seconds more for the same verdict. Rejected.
- **Lighthouse's own Chrome launcher.** It starts whichever Chrome is installed, outside the egress proxy. Rejected.
- **Applied throttling.** It slows the real network and CPU, so each run takes several times longer and varies more. Rejected.
- **The PageSpeed Insights API.** It sends the page's address to a third party, cannot reach a local target, and needs a key for regular use. Rejected.

## Consequences

- On the fixture site the agent takes about 14 seconds on the clean page (one run per preset) and 40 to 50 seconds on the defects page (two runs per preset).
- Lab results are reported as lab results. They never claim a Core Web Vitals verdict, and Total Blocking Time is never reported as INP.
- The lab browser stays open until the run ends, so later presets and retries do not pay for a new launch.
- Stage 8b adds the other scenarios, measured with what the browser reports ([ADR-0026](0026-performance-live-measurements.md)); stage 8c adds the load test.
