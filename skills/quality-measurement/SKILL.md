---
name: quality-measurement
description: How a run turns check results into quality measures a reader can trust - ISO/IEC 25023 measure functions with their base measures, the ISO/IEC 25040:2024 evaluation process, Goal-Question-Metric, measurement scales and what each allows, lab variance and field percentiles, the measures and the release recommendation the report holds, and the popular metrics a run must not fake. Use when computing, reporting or judging a quality measure, a rating or a release recommendation.
license: Proprietary (see LICENSE)
metadata:
  author: agentic-site-validator
  version: "1.1"
---

# Quality measurement

A number in a report is only as good as its definition. Every measure names its base measures, its function, its scale, its unit and the rule that judges it.

## Measures as ISO/IEC 25023 defines them

- A **base measure** is counted or timed directly: checks passed, requests that failed, milliseconds to the largest paint.
- A **measurement function** combines base measures. ISO/IEC 25023 uses a few forms: **X = A / B** (a proportion: 0 to 1), **X = 1 − A / B** (when A counts failures) and a count or a time on its own.
- Always show A and B next to X: "checks passed 18 of 21 (0.86)", never "86%" alone. A ratio over three checks is not the same evidence as one over three hundred.

## Scales decide the arithmetic

| Scale | Examples in a run | Allowed |
|---|---|---|
| Nominal | Check status, characteristic, agent | Counts, mode |
| Ordinal | Severity, confidence, a rating | Counts, median, order. Never a mean |
| Interval | A clock time | Differences |
| Ratio | Milliseconds, bytes, counts, proportions | Means, ratios, percentiles |

Severity and confidence are ordinal: average counts of them, never the labels. A weighted score built on them, such as the judge's rubric, is a decision of the tool, labeled as such, not a measurement.

## Goal, question, metric

Start from the reader's goal, not from the data at hand (Basili, Caldiera and Rombach). Each section of the report answers one question:

| Goal of the reader | Question | Measures |
|---|---|---|
| Decide whether the page can ship | Does it fail any rule it must meet? | Failed checks by oracle, severity and confidence; the release recommendation |
| Trust the evaluation | How much of the plan concluded? | Evaluation coverage, scenario coverage, inconclusive checks with reasons |
| Prioritize fixes | Where are the defects, and how sure are we? | Findings by severity and confidence, incidents, confirmation rate |
| Compare with the market | How does it rank on public thresholds? | Core Web Vitals, WCAG and ABNT NBR 17225 failures, security headers |

## The evaluation process

ISO/IEC 25040:2024 describes an evaluation in stages; a run follows them:

| Stage | In a run |
|---|---|
| Establish the evaluation requirements | The URL, the options, reconnaissance's profile and the quality model's parts in scope |
| Specify the evaluation | The checks of `docs/CHECKS.md`: measures, oracles and thresholds, chosen before measuring |
| Design the evaluation | The plan: agents, scenarios ranked by risk, devices and budgets |
| Execute the evaluation | Captures, analyzers, confirmation on a second load |
| Conclude the evaluation | The completion report, its measures, its limits and what was not assessed |

The evaluator sets the decision criteria. The tool's ratings and release rules below are the tool's criteria, published so a reader can apply their own.

## The measures the report holds

They sit in the `quality` section of the JSON export. The page for the owner of the site shows the rating of each characteristic and explains the rest in words ([ADR-0044](../../docs/adr/0044-a-report-for-the-owner-of-the-site.md)). The design criteria are left out: they have a grade of their own ([ADR-0043](../../docs/adr/0043-design-grade-and-review.md)).

A check counts once over its devices: it failed if it failed on any device, and is inconclusive only when it was on every device.

| Measure | Function | Reads as |
|---|---|---|
| Check pass rate, overall and per characteristic | A = checks passed; B = checks decided (passed + failed); X = A / B | Share of decided checks that passed. Checks awaiting review are shown apart: a heuristic never fails |
| Evaluation coverage | A = checks concluded (passed, failed or review); B = checks attempted (all but not applicable); X = A / B | How much of the plan reached a verdict. The rest is inconclusive, each with its reason |
| Scenario coverage | A = planned scenarios that ran; B = applicable scenarios: planned, or left out for budget; X = A / B | How much of the risk-ranked plan ran |
| Confirmation rate | A = confirmed findings; B = all findings; X = A / B | How much of what was reported reproduced on a second load or is a static fact |
| Findings by severity and confidence | Counts per pair | Where the risk is, without averaging ordinal labels |
| Incidents | Count of root causes after consolidation; findings per incident | How many distinct problems to fix |
| Conformance gaps | Failed checks with a standard oracle, per standard and clause | Which published rules the page breaks: WCAG 2.2, RFC 9110 and others |

**Rating per characteristic** (the tool's criteria): *does not meet* when a check fails with severity critical, or major and confirmed; *partly meets* with any other failed check or a check awaiting review; *meets* when every decided check passed; *not assessed* when no check concluded.

**Release recommendation** (the tool's exit criteria, after ISTQB's): *not ready* for a failed check of severity critical, or major and confirmed; *ready with risks* for other failed checks, checks awaiting review or evaluation coverage below 0.8; *ready* otherwise; *not assessed* when the run did not complete. Each comes with its reasons.

## Lab and field numbers

- A lab measure varies from load to load. Report the median of the runs with their spread, and call one run indicative (`lab-measurement-method`).
- Core Web Vitals are judged at the **75th percentile** of real visits: LCP up to 2.5 s, INP up to 200 ms and CLS up to 0.1 are good. Only field data, such as the Chrome UX Report, gives that percentile; a lab value is labeled lab.
- Compare with a market baseline only when the run has the number, such as the HTTP Archive's Web Almanac for page weight. Never estimate a baseline from memory.

## Measures a run must not fake

Defect removal efficiency, defect density per thousand lines, mean time between failures and uptime need the team's history, the code or long observation. A single run has none of them. Name them as outside the run's reach instead of approximating them.

## References

- [ISO/IEC 25023:2016](https://www.iso.org/standard/35747.html), measurement of system and software product quality.
- [ISO/IEC 25040:2024](https://www.iso.org/standard/83467.html), quality evaluation framework.
- Victor R. Basili, Gianluigi Caldiera and H. Dieter Rombach, "The Goal Question Metric Approach", *Encyclopedia of Software Engineering*, Wiley, 1994.
- Norman Fenton and James Bieman, *Software Metrics: A Rigorous and Practical Approach*, 3rd edition, CRC Press, 2014: measurement theory and scale types.
- S. S. Stevens, "On the Theory of Scales of Measurement", *Science* 103(2684), 1946.
- ISTQB, [CTFL Syllabus v4.0.1](https://www.istqb.org/wp-content/uploads/2024/11/ISTQB_CTFL_Syllabus_v4.0.1.pdf): exit criteria and test metrics, 5.1 and 5.3.
- web.dev, [Web Vitals](https://web.dev/articles/vitals): thresholds at the 75th percentile.
