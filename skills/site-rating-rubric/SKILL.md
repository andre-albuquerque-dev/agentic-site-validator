---
name: site-rating-rubric
description: The judge's scoring rubric - area scores from incidents and Lighthouse, severity and confidence weights, area weights, grade bands, caps for critical incidents, when no grade is given, benchmarks and the structure of an evidence-cited verdict. Use when scoring a run or writing the verdict.
license: Apache-2.0
metadata:
  author: agentic-site-validator
  version: "1.3"
---

# Site rating rubric

## Area scores, 0 to 100

Visual, responsive, DOM, console and network start at 100. Each check that failed in the area subtracts once: the severity weight times the confidence multiplier of its worst incident, with a floor of 0 for the area.

- **Per check, not per occurrence.** Five duplicate ids or five missing links are one failed check. The number of places that show it ranks the fixes and is reported next to the deduction; it does not multiply the loss. Lighthouse scores an audit the same way, whatever the number of failing elements.
- **Review takes no points.** A check sent to review, because its oracle is a heuristic or its value sits in a threshold's review band, failed nowhere: its incidents are listed for review and subtract nothing. A heuristic never fails ([ADR-0019](../../docs/adr/0019-check-catalog-and-results-model.md)).

| Severity | Weight | | Confidence | Multiplier |
|---|---|---|---|---|
| `critical` | 40 | | `confirmed` | 1.0 |
| `major` | 15 | | `likely` | 0.6 |
| `minor` | 5 | | `possible` | 0.3 |
| `info` | 0 | | | |

Performance is the mean of the median Lighthouse performance scores of the mobile and desktop presets. When field data exists, a Core Web Vital in the poor range caps the score at 49, and one that needs improvement caps it at 89, matching Lighthouse's bands. Performance findings explain the score and do not subtract again. A load test is reported on its own and does not enter the grade.

## Count once

Each incident counts once, in the area of its root cause. Its effect on other areas is mentioned in the verdict, never subtracted twice. Within the area, each failed check counts once.

## Grade

- The overall score is the weighted mean of the areas with coverage. Default weights: performance 20, visual 20, responsive 20, network 15, DOM 15, console 10.
- Bands: A from 90, B from 80, C from 70, D from 60, F below 60.
- Caps: one confirmed `critical` incident of a failed check limits the grade to C; two or more limit it to D.
- Low coverage: count one result per check and device. When fewer than 80% of those that applied concluded, the grade is at most B; when fewer than half did, there is no grade ([ADR-0040](../../docs/adr/0040-low-coverage-grade-and-claude-in-the-server.md)).
- No grade when the inconclusive areas hold more than half of the weight. Say that coverage was insufficient.

## Maintainability signals

DOM size and depth, the testability score, the share of semantic HTML, the number of third parties, console noise and script weight. Report them next to the grade; they inform the verdict without changing scores, so no evidence counts twice.

## Benchmarks

- Core Web Vitals thresholds, always.
- Chrome UX Report data for the origin, when the user provided a key.
- Competitor URLs the user asked to compare, validated in quick mode.
- Only numbers the run actually has. Never estimate a benchmark from memory; say "not available".

## Quality characteristics

Name each incident's ISO/IEC 25010:2023 characteristic and sub-characteristic, so readers can map the report onto their own quality model ([ADR-0019](../../docs/adr/0019-check-catalog-and-results-model.md)). Classify by the effect on visitors, not by the agent that found it: a failing API is functional correctness when it empties the product list, and faultlessness when nothing visible breaks.

| Effect on visitors | Characteristic: sub-characteristic |
|---|---|
| A feature does not work or gives a wrong result: content an API failed to fill, a wrong price, a dead control | Functional suitability: functional correctness |
| A defect that does not stop the page yet: uncaught exceptions, intermittent failures, a failing third party | Reliability: faultlessness |
| Slow loading or interaction; heavy or wasted resources | Performance efficiency: time behaviour, resource utilization |
| A layout or feature that breaks on some devices or engines | Flexibility: adaptability |
| Barriers for people with disabilities, such as WCAG failures | Interaction capability: user assistance, the 2023 name for accessibility |
| Barriers for visitors of another language or culture: untranslated text, foreign date or currency formats | Interaction capability: inclusivity |
| Hard to operate: unclear or tiny controls, no feedback, traps | Interaction capability: operability |
| A careless look, or a deceptive pattern | Interaction capability: user engagement |
| Missing protections: security headers, cookie flags, mixed content; cookies set before consent | Security: confidentiality and integrity |
| Hard to test or diagnose: no stable locators, a noisy console | Maintainability: testability, analysability |

The completion report lists the characteristics a run cannot assess, such as safety, as not assessed rather than passed.

## The verdict

1. The grade, or the reason there is none, and one sentence that explains it.
2. Area scores, each with the incidents behind it.
3. The five fixes with the highest impact: failed checks before those for review, then severity, confidence and reach. Label effort as an estimate.
4. Benchmark comparisons.
5. Limits: inconclusive areas, emulation, a single page, no logged-in content.

Every claim cites a finding or incident ID.

## References

- Chrome for Developers: [Lighthouse performance scoring](https://developer.chrome.com/docs/lighthouse/performance/performance-scoring), [Lighthouse accessibility scoring](https://developer.chrome.com/docs/lighthouse/accessibility/scoring), an audit passes or fails whatever the number of elements, and [Chrome UX Report](https://developer.chrome.com/docs/crux).
- web.dev: [Web Vitals](https://web.dev/articles/vitals).
- [ISO/IEC 25010:2023](https://www.iso.org/standard/78176.html), and the [ISO 25000 portal's summary](https://iso25000.com/index.php/en/iso-25000-standards/iso-25010).
