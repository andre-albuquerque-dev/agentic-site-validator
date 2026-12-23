---
name: test-fundamentals
description: The ISTQB Foundation Level fundamentals (CTFL v4.0.1) applied to validating a live website - the seven principles as working rules, error, defect and failure, the test types a run performs, the test techniques each agent applies, risk-based prioritization, coverage with its denominator, confirmation and regression testing, exit criteria and test reports. Use when planning, designing or reporting a check, or when a verdict depends on what testing can and cannot show.
license: Proprietary (see LICENSE)
metadata:
  author: agentic-site-validator
  version: "1.0"
---

# Test fundamentals

A run is **system testing of a deployed page from the outside**: black-box, without the code, the requirements or the team. Its test basis is what an external tester can cite: published standards, the page's own claims and what comparable sites do. Most of what it tests is non-functional: performance efficiency, compatibility, interaction capability, security and reliability.

## The seven principles as working rules

| Principle (CTFL v4.0.1, 1.3) | What it changes in a run |
|---|---|
| Testing shows the presence, not the absence, of defects | `passed` means "this check found no failure under these conditions", never "no defects". The report always says what was not covered |
| Exhaustive testing is impossible | Scenarios, devices and interactions are selected by risk, within budgets. A skipped scenario carries its reason |
| Early testing saves time and money | A recommendation names where the defect is cheapest to stop next time: a lint rule, a CI check, a design-system token |
| Defects cluster together | When a component fails, spend the next follow-up around it: the same template, the same third party, the same breakpoint |
| Tests wear out | Vary what repeats: search terms, the order of interactions, devices. Never repeat an attempt the same way |
| Testing is context dependent | The page type and the profile choose the scenarios: a checkout is not tested like documentation |
| Absence-of-defects fallacy | Passing every check does not mean the site serves its visitors. The verdict names what a run cannot assess, such as quality in use |

## Words that keep findings honest

- A person's **error** leaves a **defect** in code or content, and the defect can cause a **failure** that someone observes. A run observes failures and infers defects. It never claims to know the error or the person.
- A **false positive** reports a failure that is not there; a **false negative** misses one. Prefer `inconclusive` to a false positive: a wrong finding costs a team more than a missing one.
- The **test oracle** decides whether a result is correct: a standard, the page's own consistency, or a named heuristic ([ADR-0019](../../docs/adr/0019-check-catalog-and-results-model.md)).
- **Confirmation testing** reruns what failed: a second load confirms a candidate defect. **Regression testing** compares runs: a fingerprint tells new, fixed and still-failing checks apart.
- **Static testing** examines without executing: markup, headers and structured data. **Dynamic testing** executes: loads, interactions, measurements.

## Test techniques and where agents use them

| Technique (CTFL v4.0.1, chapter 4) | Applied in a run |
|---|---|
| Equivalence partitioning | One search term that should match and one that should not; one product card per card template; one device per class (phone, tablet, desktop) |
| Boundary value analysis | The width scan between the widest failing and the narrowest passing device, down to 320 CSS px (WCAG 1.4.10); the first and last slide; the longest label; a measure just past its threshold |
| Decision table testing | Consent: banner shown × reject offered × trackers before the choice; cache: `Cache-Control` × validator × status |
| State transition testing | Menus, tabs, accordions, dialogs and carousels: each event moves to the expected state, Escape closes, nothing throws on the way |
| Error guessing | The failure lists of the specialist skills: hydration mismatches, mixed content, missing `alt`, overflow from a fixed width |
| Checklist-based testing | WCAG 2.2 and ABNT NBR 17225, the OWASP header list, technical SEO; each item cites its source |
| Exploratory testing | A short charter as a follow-up, when budget is left: "Explore *element* with *technique* to discover *risk*" |

White-box techniques such as statement and branch coverage need the code: a run cannot apply them, and the report says so instead of implying them.

## Risk-based testing

- **Risk level = likelihood × impact** (CTFL v4.0.1, 5.2). Likelihood rises with client rendering, many third parties, a framework the profile names and defects already found nearby. Impact rises with the page's purpose (checkout over docs), reach (every device over one) and how hard the failure blocks a visitor (an accessibility barrier can block a task entirely).
- The planner ranks scenarios by risk, and the report keeps the ranking with its reasons.
- **Product risk** is a defect of the site. **Project risk** threatens the run itself: a block, a rate limit, a budget. Project risk makes results `inconclusive`, never findings.

## Coverage

Coverage is always a ratio with its denominator: scenarios run of those planned, checks concluded of those attempted, devices captured of the matrix, controls exercised of those found. Low coverage weakens every `passed` (principle 1); state it next to the result, never only in a footnote.

## Exit criteria

A run is complete when every planned scenario ran or was skipped with its reason, every failed check was confirmed or reported at the confidence its evidence supports, and coverage is stated. Whether the site is **ready** is a separate decision with its own criteria, in `quality-measurement`.

## Reports

- **Status report** while the run works: progress against the plan, what blocks it, measures so far.
- **Completion report** at the end: what was tested, deviations from the plan, the measures, residual risks and what was not assessed. Both follow ISO/IEC/IEEE 29119-3 ([ADR-0019](../../docs/adr/0019-check-catalog-and-results-model.md)).
- A **defect report** has an identifier, a title, the expected and the actual result, the environment (device, engine, capture), severity, evidence, the oracle and how it was reproduced: `defect-reporting` has the details.

## References

- ISTQB, [Certified Tester Foundation Level Syllabus v4.0.1](https://www.istqb.org/wp-content/uploads/2024/11/ISTQB_CTFL_Syllabus_v4.0.1.pdf) (2024): principles 1.3, techniques chapter 4, risk 5.2, reports 5.3, defect reports 5.5. In Brazil the syllabus and exam are offered in Portuguese through BSTQB, the Brazilian ISTQB board.
- ISO/IEC/IEEE 29119-3:2021, test documentation: status and completion reports.
- Ståle Amland, "Risk-based testing: risk analysis fundamentals and metrics for software testing including a financial application case study", *Journal of Systems and Software* 53(3), 2000.
