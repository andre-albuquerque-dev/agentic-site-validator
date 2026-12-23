---
name: site-rating-rubric
description: The judge's scoring rubric - a technical grade from which every failure takes a share by its severity and confidence, a design grade made from measured criteria and an optional review, grade bands, what holds a grade back when something was not checked, benchmarks and the structure of an evidence-cited verdict. Use when scoring a run or writing the verdict.
license: Proprietary (see LICENSE)
metadata:
  author: agentic-site-validator
  version: "2.0"
---

# Site rating rubric

## Two grades, never averaged

- **Technical:** how well the page works. It comes from every check that judges a fact.
- **Design:** how well the page looks. It comes from the criteria of `visual.design`, and from the design critic's review when the user asked for one ([ADR-0043](../../docs/adr/0043-design-grade-and-review.md)).

A page can work well and look dated, or the other way round. An average would hide both.

## The technical score

It starts at 100, and every failed check takes a share of what is left ([ADR-0042](../../docs/adr/0042-every-failure-lowers-the-grade.md)):

| Severity | Share | | Confidence | Of that share |
|---|---|---|---|---|
| `critical` | 35% | | `confirmed` | all |
| `major` | 11% | | `likely` | 0.6 |
| `minor` | 4% | | `possible` | 0.3 |
| `info` | 0 | | | |

- **Shares multiply, they do not add up.** Every failure lowers the grade, whatever came before it, and the score never reaches zero by the number of small ones alone.
- **A check sent to review takes 0.3 of its share.** Its oracle is a heuristic or its value sits between good and poor, so it may be a false alarm. It still never fails ([ADR-0019](../../docs/adr/0019-check-catalog-and-results-model.md)).
- **Each further defect of the same check takes a quarter of its share.** Twelve images without a text alternative are one problem in twelve places, not twelve problems.
- **Each incident counts once,** in the check of its root cause. Its other effects are mentioned, never subtracted twice.
- **Performance is judged like the rest,** by its checks: LCP, CLS, TBT and the others against their thresholds. Lighthouse's own score is a metric of the run and does not enter the grade.
- The score is rounded down.

## The design score

It starts at 100 too. Each criterion earns 0 to 100 points on its own scale ([CHECKS.md](../../docs/CHECKS.md#design)) and takes a share of what is left in proportion to the points it misses: up to 25% for a criterion that weighs more, up to 15% for the others. With fewer than half of the criteria measured, there is no design grade.

The design critic's rating, when the user asked for it, is the mean of its four facets and makes half of the grade. It is an opinion, and the report says so.

## Grade bands

A from 90, B from 80, C from 70, D from 60, F below 60, for both grades.

## What was not checked

It takes no points, since nobody saw a problem there. It holds the technical grade back instead:

- **At B, 89 at most,** when an agent has no result, or when fewer than 80% of the results, one per check and device, concluded.
- **No grade** when four of the six agents have no result, or when fewer than half of the results concluded.

## Maintainability signals

DOM size and depth, the testability score, the share of semantic HTML, the number of third parties, console noise and script weight. They are metrics of the run: they help to explain a grade and never change it, so no evidence counts twice.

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

1. Both grades, or the reason there is none, and what they mean for a visitor.
2. What took the most points from each.
3. The five fixes that give back the most points, with the grade each one leads to. Label effort as an estimate.
4. Benchmark comparisons, when the run has them.
5. Limits: what was not checked, emulation, a single page, no logged-in content.

Every claim cites a finding, an incident or a design criterion.

## References

- Chrome for Developers: [Chrome UX Report](https://developer.chrome.com/docs/crux).
- Moshagen and Thielsch, [Facets of visual aesthetics](https://www.uni-muenster.de/OWMS/uploads/drafts_thielsch/pdf/moshagen_2010.pdf), 2010: the four facets of the design grade.
- web.dev: [Web Vitals](https://web.dev/articles/vitals).
- [ISO/IEC 25010:2023](https://www.iso.org/standard/78176.html), and the [ISO 25000 portal's summary](https://iso25000.com/index.php/en/iso-25000-standards/iso-25010).
