# ADR-0023: Agents test on published quality foundations, and the report measures the result

- **Status:** Accepted
- **Date:** 2026-12-15
- **Builds on:** [ADR-0019](0019-check-catalog-and-results-model.md) (checks and results), [ADR-0021](0021-niche-knowledge-as-skills.md) (niche knowledge as skills), [ADR-0022](0022-proactive-agents.md) (confirmation)

## Context

Each agent had niche skills for its area, and every check had an oracle and an ISO/IEC 25010:2023 characteristic. Three things were missing for a report that a quality engineer, a client or an auditor would accept:

- **No shared testing discipline.** The agents knew their area's defects, but not the vocabulary and techniques of a professional tester: oracles, equivalence partitions, boundary values, risk as likelihood × impact, coverage with its denominator, exit criteria.
- **No measures.** The report listed checks and findings, but nothing summarized them in a form a reader could verify or compare between runs: no pass rate, no coverage, no rating per characteristic, no release recommendation.
- **No Brazilian basis.** The tool targets Brazilian sites too, and ABNT NBR 17225:2025 and the Inclusion Law's article 63 were not in any agent's knowledge.

## Decision

1. **Five quality-foundation skills.** `test-fundamentals` (ISTQB CTFL v4.0.1), `quality-model` (ISO/IEC 25010:2023 and 25019:2023), `quality-measurement` (ISO/IEC 25023 and 25040:2024, goal-question-metric, measurement theory), `brazilian-conformance` (NBR 17225, the Inclusion Law, eMAG) and `passive-security-review` (OWASP Top 10:2025 for a passive run). They load as [docs/SKILLS.md](../SKILLS.md#which-agent-loads-what) shows.
2. **A validation playbook per agent.** Each specialist's definition names the ISTQB techniques it applies, its measures with function, unit and oracle, and the quality characteristics it covers. The lead maps a run to the ISO/IEC 25040 stages; the judge explains the grade with the measures.
3. **The report computes quality measures.** `report.quality` holds the check pass rate, evaluation and scenario coverage, the confirmation rate, findings by severity and confidence, incidents, conformance gaps per standard and clause, a rating per characteristic and a release recommendation with its reasons ([QUALITY-MODEL.md](../QUALITY-MODEL.md)). Every ratio keeps its numerator and denominator.
4. **The ratings and the recommendation are the tool's criteria.** The report says so, so a reader can apply their own: ISO/IEC 25040 leaves decision criteria to the evaluator.

## Consequences

- Two runs of the same page can be compared measure by measure, and a reader can redo every ratio.
- A heuristic never fails a characteristic: it makes it *partly meets* at most.
- A characteristic with no concluded check is *not assessed*. Safety always is, since a website run cannot observe it.
- The measures are computed in code, so the judge explains them but cannot change them.
- Each agent's prompt grows by its playbook: about 200 tokens for the judge, up to about 600 for `dom` and `network`, within each role's token budget. Skill bodies load only when their description matches the task, as before.

## Alternatives considered

- **A single quality score.** Rejected: it averages ordinal labels, which measurement theory does not allow, and hides which characteristic failed. The judge's grade stays, explained by the measures.
- **Count each device result as a check.** Rejected: the responsive and visual checks run on eight devices and would outweigh every other check. Device detail stays in each agent's results.
- **Estimate defect density or uptime.** Rejected: a single run has no code and no history. The report names them as out of reach.
