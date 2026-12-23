---
name: lab-measurement-method
description: How the tool's lab performance numbers are produced and how far they can be trusted - the Lighthouse score and its weights, the mobile and desktop throttling presets, CPU calibration by benchmarkIndex, cold loads, variance and medians, web-vitals in a scripted page, the egress proxy's effect on timings, and what lab data cannot claim against field data. Use when running or reporting lab measurements, or when a lab number seems to contradict field data or another tool.
license: Proprietary (see LICENSE)
metadata:
  author: agentic-site-validator
  version: "1.2"
---

# Lab measurement method

`performance-diagnosis` says what a number means for visitors; this skill says how far the number itself can be trusted. Every performance result states its preset, the number of runs, the spread and the machine's `benchmarkIndex`.

## The Lighthouse performance score

- Weights, since Lighthouse 10: Total Blocking Time 30%, Largest Contentful Paint 25%, Cumulative Layout Shift 25%, First Contentful Paint 10%, Speed Index 10%.
- Each metric maps to a 0–100 score on a log-normal curve derived from HTTP Archive data, and the weighted average is the score. Bands: 0–49 poor, 50–89 needs improvement, 90–100 good.
- The score is a lab summary, not a Core Web Vitals verdict: it contains no INP, and only field data at the 75th percentile decides whether a page passes. Report the metric values first and the score second.
- A few points between runs is noise; compare medians.

## Presets

| Preset | Network | CPU | Screen |
|---|---|---|---|
| Mobile, the default | 150 ms round trip, 1.6 Mbps down, 750 Kbps up | 4× slower than the machine | 412 × 823 CSS pixels at 1.75×, a Moto G Power |
| Desktop | 40 ms round trip, 10 Mbps | Not slowed | 1350 × 940 at 1× |

By default Lighthouse throttles by simulation: the page loads unthrottled, and its Lantern model computes the throttled load. Name the preset and the throttling method in every result.

## The machine matters: `benchmarkIndex`

The 4× CPU slowdown is relative to the machine running the tool. Lighthouse records the machine's `benchmarkIndex` in every report; its documentation places desktops at about 1000 to 2000 and mid-tier phones at 125 to 800. On a weak machine the mobile preset simulates a slower phone than intended, and Lighthouse adds a warning. Record the index with the results, compare runs only between machines of similar index, and when the index falls below the desktop range, say that mobile results are pessimistic.

## Cold loads

Lighthouse clears the origin's storage and the browser cache before each run, so every run is a first visit. Say "first visit" in the result: repeat visits depend on the cache policy that `http-delivery` judges.

## Variance

- Lighthouse's variability guide rates page nondeterminism (ads, A/B tests, rotating content) and resource contention on the machine as high-impact sources, and no throttling method removes page nondeterminism.
- The guide reports that the median of 5 runs is about twice as stable as one run. The tool runs each preset one to three times ([ADR-0025](../../docs/adr/0025-adaptive-lab-runs.md)): once when every metric is clearly good, twice when one is not or sits within 10% of a threshold's limit, and three times when the first two disagree on a metric's band. Report the median and the spread, and lower the confidence when the spread is wide, by the rule in `performance-diagnosis`.
- A finding is confirmed only when every run shows it. One run's findings stay possible.
- Performance runs alone, in the quiet phase of [ADR-0020](../../docs/adr/0020-resource-aware-admission.md), so the tool's own work does not compete for the CPU. Other programs on the machine still can: when the CPU gate saw the machine busy during a run, say so.

## The egress proxy

Runs reach sites through the egress proxy ([ADR-0016](../../docs/adr/0016-address-pinning-egress-proxy.md)):

- The browser resolves no names, so DNS time does not appear in Navigation or Resource Timing. Never report DNS time from a run.
- No run uses HTTP/3, as `http-delivery` explains.
- Time to first byte and total times include the hop through the proxy on the same machine; report them as measured.

## Interactions in a scripted page

- The tool reads the browser's Event Timing entries (interactions of 16 ms or more) and Long Animation Frames entries directly, the APIs the `web-vitals` library reads ([ADR-0026](../../docs/adr/0026-performance-live-measurements.md)).
- A tap is several events with one interaction ID: pointerdown, then pointerup and click in the same frame. Its duration is its slowest event's. Its phases span every event from that one on: input delay to the first handler, processing to the last, presentation to the next paint, as the `web-vitals` attribution build measures them. A pointerup is often the slowest event, while the click's handler is the work.
- The session's CPU runs 4 times slower, as Lighthouse's mobile preset simulates, so a handler that is quick on the machine shows what a mid-range phone feels.
- With fewer than 50 interactions the slowest is the INP, so the slowest is judged, and tapped again to confirm.
- A scripted interaction yields one sample on one emulated device. Report it as interaction latency measured in the lab, never as the page's INP.

## What lab results cannot claim

- That the page passes or fails Core Web Vitals: only field data at the 75th percentile decides.
- INP: the lab has Total Blocking Time and the measured interaction, not real visitors' interactions.
- Field CLS: lab tools measure shifts during the load, while visitors also shift the page as they read and scroll, so field CLS can be higher.
- Other devices, networks and places: each preset simulates one device on one connection.
- A sum of field LCP subparts: the Chrome UX Report gives each subpart at its own 75th percentile, so they do not add up to the LCP 75th percentile. Use them for relative weight only.

## References

- Lighthouse: [performance scoring](https://developer.chrome.com/docs/lighthouse/performance/performance-scoring), [throttling](https://github.com/GoogleChrome/lighthouse/blob/main/docs/throttling.md) and [variability](https://github.com/GoogleChrome/lighthouse/blob/main/docs/variability.md).
- [web-vitals](https://github.com/GoogleChrome/web-vitals) (Google, Apache-2.0): reporting and the attribution build.
- Chrome UX Report: [metrics methodology](https://developer.chrome.com/docs/crux/methodology/metrics). web.dev: [CLS](https://web.dev/articles/cls).
