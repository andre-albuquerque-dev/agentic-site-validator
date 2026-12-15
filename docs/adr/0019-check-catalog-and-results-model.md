# ADR-0019: A catalog of checks, each with an oracle and one of five statuses

- **Status:** Accepted
- **Date:** 2026-12-14
- **Builds on:** [ADR-0009](0009-adaptive-scenario-planning.md) (scenarios), [ADR-0018](0018-capture-once-analyze-many.md) (captures)

## Context

Agents return findings: the problems they saw. A report made only of problems cannot answer the first question a user asks, "what did you verify?". An empty list may mean the page passed, the agent was blocked, or the check never ran. A team that pays for a validation, or a CI pipeline that gates a release on it, needs every checkpoint: what was verified, against which rule, with what measurement, and the result.

Software testing already has the concepts:

- a **test oracle** is the source that decides whether a result is correct (ISTQB glossary);
- ISO/IEC/IEEE 29119-3:2021 defines the **test status report** (clause 7.3: progress against the plan, factors blocking progress, test measures, new risks) and the **test completion report** (clause 7.4: testing performed, deviations from the plan, completion evaluation, factors that blocked progress);
- ISO/IEC 25010:2023 gives nine **product quality characteristics** to group results: functional suitability, performance efficiency, compatibility, interaction capability, reliability, security, maintainability, flexibility and safety.

## Decision

### 1. Checks

A **check** is a typed definition in the engine, one per verifiable rule. A scenario (ADR-0009) says how an agent exercises the page; a check says what is verified and how the result is judged. One scenario runs one or more checks.

| Field | Example |
|---|---|
| `id` | `responsive.no-horizontal-scroll` |
| `agentId` | `responsive` |
| `verifies` | The page does not scroll sideways at the device width |
| `oracle` | `standard`: WCAG 2.2, 1.4.10, with its link |
| `quality` | Flexibility: adaptability |
| `appliesWhen` | Conditions from the profile vocabulary, such as `feature:forms` |
| `threshold` | For measured checks: `document width ≤ viewport width`, or `LCP ≤ 2.5 s` to pass and `≤ 4 s` for review |
| `severity` | The severity of a failure |
| `devices` | Every profile, mobile only, or desktop only |

The catalog is listed in `docs/CHECKS.md`, which the docs check keeps in sync with the code, as it does for scenarios.

### 2. Oracles

| Kind | Decides by | Example |
|---|---|---|
| `standard` | A published rule, cited as a structured reference | WCAG 2.2 SC 1.4.10; RFC 9110 §15; the Core Web Vitals thresholds |
| `consistency` | The page against itself, its own claims or what comparable sites do | The declared language against the language of the text |
| `heuristic` | A named rule of thumb | Nielsen's heuristics; Fitts's law |

A heuristic can be wrong, so **a check with a heuristic oracle reports `review`, never `failed`.**

### 3. Five statuses

| Status | Meaning | Counts as |
|---|---|---|
| `passed` | The oracle was applied, and the page met it | Passed |
| `failed` | The page broke a `standard` or `consistency` oracle, with evidence | Failed |
| `review` | A measurement in the band between pass and fail, or a heuristic flag: a person decides | Neither; shown with what to look at |
| `inconclusive` | The check could not be applied: a blocked capture, a budget that ran out, a limit of emulation. Always with the reason | Excluded |
| `not-applicable` | The profile shows the check does not apply, such as label checks on a page without forms | Excluded; listed, so coverage is explicit |

`inconclusive` is never a failure and never a pass. An agent's `AgentResult.status` derives from its check results.

### 4. Check results

Each applicable check yields a `CheckResult`: the check ID, the status, the reason when `inconclusive` or `not-applicable`, the measurements with their units and the device and capture each came from, the IDs of the findings that explain a `failed` or `review` result, and the confidence, which follows reproduction as before.

- **Findings stay** as the explanation of a problem: evidence, cause, recommendation and references. A finding gets the `checkId` of its check. A finding with no check comes from exploration, a follow-up or Claude, and the report lists it apart.
- **Fingerprints.** Each result carries a stable hash of the check, the device and its normalized evidence (a URL without its query, a selector), so a later run can tell what is new, what was fixed and what still fails.
- **Live.** An agent publishes `check.result` on the bus as each check concludes, so the live view fills its checklist as the run goes. The catalog bounds how many there are, so they are always logged.

### 5. The report follows ISO/IEC/IEEE 29119-3

- **During the run**, the live view is a test status report: checks done against checks planned, per agent; what blocks progress (obstacles, waits for capacity); counts per status; critical failures as new risks; what is still planned.
- **At the end**, the report is a test completion report: what ran, deviations from the plan (skipped scenarios, `inconclusive` checks, escalations), coverage per quality area, what blocked progress, and the risks that remain because something could not be checked.
- Results are grouped by ISO/IEC 25010:2023 characteristic. Most fall under interaction capability (user assistance, the 2023 name for accessibility, plus inclusivity, operability and user engagement), reliability (faultlessness), performance efficiency (time behaviour), flexibility (adaptability), security (confidentiality) and maintainability (testability).

### 6. Exports

- **JSON:** the versioned report.
- **HTML:** one standalone file, readable offline.
- **JUnit XML,** for CI: one test suite per agent and one test case per check and device. `failed` becomes a `<failure>`; `inconclusive` and `not-applicable` become `<skipped>` with the reason; `review` passes with a marker. A pipeline fails only on `failed` by default, and can opt in to fail on `review`.

## Alternatives considered

- **Findings only,** as now. They cannot show what passed, and an empty list is ambiguous. Rejected.
- **Pass or fail only.** A measurement in the gray band and a heuristic flag would become false failures, and a blocked check would become a false pass or fail. Rejected.
- **A weighted score as the main result,** as Lighthouse does. A number without its checks cannot be acted on; the judge still computes a score from the check results (stage 10). Rejected as the main result.
- **SARIF as the CI export.** It describes locations in source code; a runtime check on a web page fits it poorly, while nearly every CI system reads JUnit. Can be added later.

## Consequences

- Stage 4d adds the `Check` and `CheckResult` schemas, the `check.result` event and `Finding.checkId`.
- Each agent's stage (5 to 8) delivers its checks with golden tests: a fixture page that passes each check, and one that fails it.
- The judge (stage 10) scores from check results, excluding `inconclusive` and `not-applicable`. The UI (stage 11) shows the checklist, the device matrix and the incidents.
- A user sees what was verified, against which rule, and what could not be checked, which is what a paid validation has to show.
