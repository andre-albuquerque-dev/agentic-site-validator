# ADR-0033: The judge scores and grades by code; Claude may only rewrite the verdict's text, and every sentence must cite the report

- **Status:** Accepted, amended by [ADR-0037](0037-real-site-audit-and-rubric-per-check.md) and then [ADR-0042](0042-every-failure-lowers-the-grade.md): one technical score that every failure lowers, with no areas or weights, next to the design grade of [ADR-0043](0043-design-grade-and-review.md)
- **Date:** 2026-12-17
- **Builds on:** [ADR-0014](0014-model-effort-and-token-budget-per-role.md) (the judge's role), [ADR-0019](0019-check-catalog-and-results-model.md) (results model), [ADR-0023](0023-quality-foundations-and-measures.md) (measures), [ADR-0028](0028-claude-client-attempt-policy.md) (the caller)

## Context

Stage 10 gives the report its verdict. `agents/judge.md` and `site-rating-rubric` define area scores, a grade, caps, the five fixes to make first and the limits of a run. The roadmap asks for deterministic scores on fixture pages, for `inconclusive` areas to stay out of the grade, for a defect several agents saw to count once, and for every claim of a Claude-written verdict to cite a finding ID that exists. Claude is optional and paid, and the tool must work fully without it.

## Decision

### Scores and grade, by code

`judge/score.ts` applies the rubric to the agents' results and the incidents the lead consolidated:

- **Incidents.** An incident counts once, in the area of its root cause: the agent of its most severe finding, then its most confident one. Its confidence is the best of its findings.
- **Most areas.** Visual, responsive, DOM, console and network start at 100. Each incident rooted there subtracts its severity weight (critical 40, major 15, minor 5, info 0) times its confidence multiplier (confirmed 1, likely 0.6, possible 0.3). The floor is 0.
- **Performance.** The area scores the mean of the median Lighthouse scores of the presets that ran. Its incidents explain that score and do not subtract again.
- **Areas without coverage.** An area has coverage only when its agent ended `passed` or `issues`. Otherwise it has no score, and the reason goes into the limits.
- **Grade.** The grade is the weighted mean of the scored areas (performance, visual and responsive 20 each, network and DOM 15 each, console 10), banded A ≥ 90, B ≥ 80, C ≥ 70, D ≥ 60, F below.
- **Caps.** One confirmed critical incident caps the grade at C, and two or more at D.
- **No grade.** There is no grade when the areas without a score hold more than half of the weight.
- **Fixes.** Up to five fixes are listed, ranked by severity, then confidence, then reach (findings, then agents). `info` incidents are never listed.

`judge/verdict.ts` writes the text in a fixed order:
1. the grade and its reason;
2. each area that lost points, with its incidents;
3. the fixes;
4. the areas without a score.

Every sentence about a defect cites its incident and finding IDs. The standing limits are stated every time: emulated devices, a single page, no logged-in content, and the load test outside the grade. The report carries this verdict on every run where an agent ran, and `null` otherwise.

### Claude rewrites the text, when the user turns it on

With Claude on, one call on the judge's role (`claude-sonnet-5-5`, medium effort) receives:
- the code's verdict;
- the incidents;
- each finding's ID, agent, severity, confidence and title, redacted.

Its prefix is cached: shared rules, `agents/judge.md`, `site-rating-rubric` and `results-communication`. It returns sentences, each with the IDs it cites. Code uses them only when every sentence passes three checks:
- it cites at least one ID, and every ID exists in the report;
- any grade it names is the grade code gave;
- every number it writes was in what it was given.

Otherwise the code's text stays, and `claudeNote` says why. Claude never changes a score, a grade, a fix or a limit. A run with no incident makes no call.

## Trade-offs (decided by the agent and recorded here)

- **Grading by code, not by the model.** The same results always get the same grade, the rubric can be audited line by line, and the tool needs no paid service to grade. The model's part is wording, which is where it helps a reader.
- **Root area by the most severe, then most confident, finding.** An incident has no explicit root cause. The finding that weighs most is the closest evidence of it, and the choice is deterministic.
- **Benchmarks.** Only the Core Web Vitals thresholds the performance agent already applies are used. Chrome UX Report field data needs a key and competitor runs need more pages, so neither is in this stage; the verdict never estimates them.

## Consequences

- `Report.verdict` is no longer always `null`. The report's schema version stays 1, because no stored report from before stage 10 exists outside tests.
- The UI of stage 11 shows `verdict.sentences` in order and links each cited ID to its incident or finding.
