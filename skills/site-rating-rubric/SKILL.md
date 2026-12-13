---
name: site-rating-rubric
description: The judge's scoring rubric - area scores from incidents and Lighthouse, severity and confidence weights, area weights, grade bands, caps for critical incidents, when no grade is given, benchmarks and the structure of an evidence-cited verdict. Use when scoring a run or writing the verdict.
license: Apache-2.0
metadata:
  author: agentic-site-validator
  version: "1.0"
---

# Site rating rubric

## Area scores, 0 to 100

Visual, responsive, DOM, console and network start at 100. Each incident whose root is in the area subtracts its severity weight times its confidence multiplier, with a floor of 0.

| Severity | Weight | | Confidence | Multiplier |
|---|---|---|---|---|
| `critical` | 40 | | `confirmed` | 1.0 |
| `major` | 15 | | `likely` | 0.6 |
| `minor` | 5 | | `possible` | 0.3 |
| `info` | 0 | | | |

Performance is the mean of the median Lighthouse performance scores of the mobile and desktop presets. When field data exists, a Core Web Vital in the poor range caps the score at 49, and one that needs improvement caps it at 89, matching Lighthouse's bands. Performance findings explain the score and do not subtract again. A load test is reported on its own and does not enter the grade.

## Count once

Each incident counts once, in the area of its root cause. Its effect on other areas is mentioned in the verdict, never subtracted twice.

## Grade

- The overall score is the weighted mean of the areas with coverage. Default weights: performance 20, visual 20, responsive 20, network 15, DOM 15, console 10.
- Bands: A from 90, B from 80, C from 70, D from 60, F below 60.
- Caps: one confirmed `critical` incident limits the grade to C; two or more limit it to D.
- No grade when the inconclusive areas hold more than half of the weight. Say that coverage was insufficient.

## Maintainability signals

DOM size and depth, the testability score, the share of semantic HTML, the number of third parties, console noise and script weight. Report them next to the grade; they inform the verdict without changing scores, so no evidence counts twice.

## Benchmarks

- Core Web Vitals thresholds, always.
- Chrome UX Report data for the origin, when the user provided a key.
- Competitor URLs the user asked to compare, validated in quick mode.
- Only numbers the run actually has. Never estimate a benchmark from memory; say "not available".

## Quality characteristics

Relate the areas to ISO/IEC 25010:2023 when explaining the verdict: performance to performance efficiency; visual and responsive to interaction capability and compatibility; console and network to reliability; security headers to security; DOM and testability to maintainability, of which testability is part.

## The verdict

1. The grade, or the reason there is none, and one sentence that explains it.
2. Area scores, each with the incidents behind it.
3. The five fixes with the highest impact, ranked by severity, reach, the page's purpose and confidence. Label effort as an estimate.
4. Benchmark comparisons.
5. Limits: inconclusive areas, emulation, a single page, no logged-in content.

Every claim cites a finding or incident ID.

## References

- Chrome for Developers: [Lighthouse performance scoring](https://developer.chrome.com/docs/lighthouse/performance/performance-scoring) and [Chrome UX Report](https://developer.chrome.com/docs/crux).
- web.dev: [Web Vitals](https://web.dev/articles/vitals).
- [ISO/IEC 25010:2023](https://www.iso.org/standard/78176.html), and the [ISO 25000 portal's summary](https://iso25000.com/index.php/en/iso-25000-standards/iso-25010).
