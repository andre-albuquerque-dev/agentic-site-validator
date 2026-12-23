# Quality model and measures

What the tool evaluates, on which published basis, and how its report measures the result. The decisions are in [ADR-0023](adr/0023-quality-foundations-and-measures.md), [ADR-0042](adr/0042-every-failure-lowers-the-grade.md) and [ADR-0043](adr/0043-design-grade-and-review.md); the agents' knowledge behind them is in the [quality foundations skills](SKILLS.md#quality-foundations).

## Basis

| Basis | What it gives the tool | Where it lives |
|---|---|---|
| [ISO/IEC 25010:2023](https://www.iso.org/standard/78176.html), product quality model | The nine characteristics. Every check maps to one characteristic and subcharacteristic | [CHECKS.md](CHECKS.md), `quality-model` |
| [ISO/IEC 25023:2016](https://www.iso.org/standard/35747.html), quality measurement | The measure form X = A / B, with A and B kept | The report's `quality` section |
| [ISO/IEC 25040:2024](https://www.iso.org/standard/83467.html), evaluation framework | The stages of an evaluation, which a run follows | [Below](#a-run-is-an-evaluation) |
| [ISTQB CTFL v4.0.1](https://www.istqb.org/wp-content/uploads/2024/11/ISTQB_CTFL_Syllabus_v4.0.1.pdf) | Test oracles, techniques, risk-based testing, coverage and exit criteria | `test-fundamentals`, [ADR-0019](adr/0019-check-catalog-and-results-model.md) |
| [ISO/IEC/IEEE 29119-3:2021](https://www.iso.org/standard/79429.html), test documentation | The live view is a test status report; the final report is a test completion report | [ARCHITECTURE.md](ARCHITECTURE.md#report) |
| WCAG 2.2 and ABNT NBR 17225:2025; RFC 9110 and 9111; OWASP Top 10:2025 and ASVS 5.0; Core Web Vitals | The oracles of the checks in each area | Each check's oracle in [CHECKS.md](CHECKS.md) |
| [VisAWI](https://aupsy.uni-wuppertal.de/en/instrumente/visawi/) (Moshagen and Thielsch, 2010), the aesthetics of websites | The four facets of the design grade: simplicity, variety, color and craft | [CHECKS.md](CHECKS.md#design), `ui-design-review` |
| Visual complexity and first impressions ([Reinecke et al., 2013](https://kgajos.seas.harvard.edu/papers/reinecke13aesthetics.pdf)), the U.S. Web Design System, the GOV.UK Design System, Nielsen Norman Group and the WHATWG HTML standard | What each design criterion measures, and why | The source of each criterion in [CHECKS.md](CHECKS.md#design) |
| Goal-question-metric (Basili, Caldiera and Rombach, 1994); measurement theory (Stevens, 1946; Fenton and Bieman, 2014); risk-based testing (Amland, 2000) | Measures that answer a question; arithmetic the scale allows; risk as likelihood × impact | `quality-measurement`, `test-fundamentals` |

## A run is an evaluation

ISO/IEC 25040:2024 describes an evaluation in stages. Each has its place in the engine:

| Stage | In a run | Code |
|---|---|---|
| Establish the evaluation requirements | The URL, the options and the site profile | `profile/reconnaissance.ts` |
| Specify the evaluation | The checks that apply, with their oracles and thresholds, fixed before anything is measured | `checks/catalog.ts` |
| Design the evaluation | Agents, scenarios ranked by risk, devices and budgets, with a reason for each choice and each skip | `scenarios/planner.ts`, `orchestrator/plan.ts` |
| Execute the evaluation | Captures, analyzers and confirmation on a second load | `capture/`, `analyzers/`, `specialists/` |
| Conclude the evaluation | Both grades, the report, its measures, its limits and what was not assessed | `judge/score.ts`, `report/build-report.ts`, `report/quality-measures.ts` |

## Coverage of the quality model

| Characteristic | Owner agents | What a run observes |
|---|---|---|
| Functional suitability | `visual`, `dom` | Content that fails to show, broken links and controls |
| Performance efficiency | `performance`, `network` | Core Web Vitals in the lab, weight, compression and caching |
| Compatibility | `console`, `network` | Third-party scripts that fail next to the page's own |
| Interaction capability | `dom`, `visual`, `responsive` | WCAG 2.2 and NBR 17225 failures, target sizes, labels, language |
| Reliability | `console`, `network`, `visual` | Errors on load and after interactions, failed requests, broken images |
| Security | `network` | Security headers, mixed content and the passive OWASP signals |
| Maintainability | `console`, `dom` | Console noise, markup that tests cannot target |
| Flexibility | `responsive` | Reflow and layout across the device matrix |
| Safety | None | Not assessed: a website run cannot observe harm to people or the environment |

The checks of each characteristic are listed in [CHECKS.md](CHECKS.md); each agent's stage in the [roadmap](ROADMAP.md) adds its own. A characteristic with no concluded check is reported as *not assessed*, never as met.

## The two grades

A characteristic says what kind of quality a check touches. A grade says how much was lost. There are two, from 0 to 100, never averaged, because a page can work well and look dated:

| Grade | Built from | What it takes from what is left of 100 |
|---|---|---|
| Technical | The 76 checks that judge a fact | Each failed check: 35% when critical, 11% when major, 4% when minor. Uncertain evidence takes 0.6 or 0.3 of that, a check for review 0.3, and each further defect of the same check a quarter |
| Design | The 22 criteria of `visual.design`, and the design critic's opinion when the user asks for it | Each criterion, by the points it misses on its own scale: up to 25% for one that weighs more, up to 15% for the others |

A from 90, B from 80, C from 70, D from 60, F below 60. What was not checked takes no points and holds the technical grade back instead ([ADR-0042](adr/0042-every-failure-lowers-the-grade.md)). The shares are the tool's choice, not a standard's: no standard says how much a missing label should cost. The report prints them, so a reader can disagree with the numbers and keep the evidence.

**How far to trust the design grade.** Its scales were set on 273 sites, 200 of them among the most accessed in Brazil, against an AI model's ratings of their images, corrected with the ratings people gave to other pages. On 67 popular sites kept apart it was 12 points away on average. It tells a dated page from a current one well, and orders today's popular sites only roughly ([ADR-0048](adr/0048-design-scales-from-popular-sites.md)).

## The measures the report holds

The report's `quality` section is computed from the run's checks, findings, plan and incidents. The page shows the rating of each characteristic, and the JSON export has all of it. The design criteria stay out of it: they are opinions about looks, however well measured, and have their own grade. A check counts once over its devices: it failed if it failed on any device; it went to review if it failed nowhere and went to review somewhere; it passed if it passed wherever it concluded; it is inconclusive or not applicable only when it was so on every device. The results per device stay in each agent's `checks`.

| Measure | Function | Field |
|---|---|---|
| Check pass rate | A = checks passed; B = checks decided (passed + failed). Checks for review are counted apart, since a heuristic never fails | `passRate`, and per characteristic |
| Evaluation coverage | A = checks concluded (passed, failed or review); B = checks attempted (all but not applicable) | `evaluationCoverage` |
| Scenario coverage | A = planned scenarios that ran; B = applicable scenarios: planned, or left out for budget | `scenarioCoverage` |
| Confirmation rate | A = confirmed findings; B = all findings | `confirmationRate` |
| Findings by severity and confidence | Counts per pair; ordinal labels are counted, never averaged | `findings` |
| Incidents | Root causes after consolidation, and findings per incident | `incidents` |
| Conformance gaps | Failed checks judged by a published standard, per standard and clause | `conformanceGaps` |

Every ratio keeps A and B, so a reader can redo the arithmetic, and has no value when B is 0.

### Rating per characteristic

The tool's criteria, published so a reader can apply their own:

| Rating | When |
|---|---|
| Does not meet | A check failed with severity critical, or major and confirmed |
| Partly meets | Any other failed check, or a check for review |
| Meets | Every decided check passed |
| Not assessed | No check concluded |

A failed check's severity is the highest among the findings it cites; its confidence is the one the check reported after confirmation.

### Release recommendation

After the ISTQB exit criteria, each recommendation with its reasons:

| Recommendation | When |
|---|---|
| Not ready | A check failed with severity critical, or major and confirmed |
| Ready with risks | Other failed checks, checks for review, or evaluation or result coverage below 0.8 |
| Ready | Every decided check passed, with enough coverage |
| Not assessed | The run did not complete, or no check concluded |

The 0.8 is the tool's choice: below it, more than one check in five reached no verdict, too many unknowns to call a page ready. Result coverage counts each check once per device, so an engine that failed on every page shows there; under 0.8 it also holds the technical grade at B, and under 0.5 there is no grade ([ADR-0040](adr/0040-low-coverage-grade-and-claude-in-the-server.md)).

## What a run does not measure

- **Quality in use** ([ISO/IEC 25019:2023](https://www.iso.org/standard/78177.html)): effectiveness, efficiency and satisfaction of real users need real users.
- **Field Core Web Vitals:** they are judged at the 75th percentile of real visits. A lab value is labeled lab.
- **Defect removal efficiency, defect density, mean time between failures and uptime:** they need the team's history, the code or long observation.

The report names them as outside its reach instead of approximating them.

## The Brazilian context

- **Accessibility:** ABNT NBR 17225:2025 sets the requirements for web content in Brazil, aligned with WCAG 2.2 level AA for regular conformance. The Brazilian Inclusion Law (Lei 13.146/2015), article 63, makes accessibility mandatory for sites of companies with headquarters or representation in Brazil and of government bodies. eMAG guides federal government sites.
- **Privacy and consumers:** the LGPD and the ANPD cookie guide, and the consumer-law rules for online stores, are in `privacy-signals`, `privacy-guard` and `ecommerce-quality`.
- **Testing practice:** the ISTQB syllabus and certifications are offered in Portuguese by BSTQB, the Brazilian board.
- **Process maturity:** MPS.BR and [MPT.Br](https://mpt.org.br/mpt_br) assess how an organization develops and tests, not a page, so no site can be "certified" by them and this tool does not claim it. A report can serve as evidence for the test practices they ask for: what was checked, against which criterion, with which result and which limits.
- **ISO in Brazil:** ABNT publishes national editions of ISO/IEC standards as NBR ISO/IEC. Check the ABNT catalogue for the edition in force before citing a national one; the tool cites the ISO/IEC editions.

The `brazilian-conformance` skill loads for pages in Portuguese and applies Brazilian law only to pages that serve Brazil.
