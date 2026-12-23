# ADR-0037: A real site audits the tool; the rubric takes points once per failed check, never for review, and the report shows the arithmetic

- **Status:** Accepted
- **Date:** 2026-12-17
- **Builds on:** [ADR-0019](0019-check-catalog-and-results-model.md) (checks, oracles and review), [ADR-0033](0033-judge-scores-by-code.md) (the judge scores by code), [ADR-0035](0035-ui-and-html-export.md) (the report page)
- **Amends:** ADR-0033's area scores and caps
- **Amended by:** [ADR-0042](0042-every-failure-lowers-the-grade.md): the rubric. A check sent to review now takes points too, and the grade has no areas

## Context

After stage 11, CI had failed on every pull request since #47, and the tool had only ever validated its fixture site. A full audit ran the tool on `https://www.youtube.com/`, the kind of public URL it exists for, and read each result against what the site really does. Each step below was measured on that site first, then fixed and covered by a test on a fixture that reproduces it.

## What the audit found, and the fixes

| Found | Cause | Fix | Test |
| --- | --- | --- | --- |
| The web tests failed in CI on Node 24 and 26 | Vitest loads the UI's tests through Vite's server pipeline, which read the engine's build; a fresh clone has none | `ssr.resolve.conditions` reads the engine from source, as the server's tests already did | The whole suite passes with no `dist` folder |
| CI's browser job ran 10.5 of its 15 minutes | Every browser test in one job on a two-core runner | Two shards of the test files on Node 24; static checks once per Node version | CI |
| DOM, console and network had no score on YouTube: 40 % of the weight | A page that requires Trusted Types refuses an assignment to a script's text, even on a detached copy, so the DOM capture threw | Script bodies are emptied with `replaceChildren()` | `trusted-types.html`, captured with its inline script removed |
| A console error "requires 'TrustedHTML' assignment" reported as the site's | Reconnaissance parsed the server's HTML with `DOMParser` inside the page, which the page refused and logged | The raw text length is read in Node (`profile/raw-text.ts`) | Reconnaissance of `trusted-types.html` leaves no error in the console and profiles it as server-rendered |
| "API endpoint returns JSON that does not parse" on Google's ad endpoint | The body starts with `)]}'`, the guard against cross-site script inclusion that the page's own code strips | Known guards (`)]}'`, `while(1);`, `for(;;);`) are stripped before parsing | `parseJson` unit tests |
| The phones "do not reach" 25 of the desktop's destinations | YouTube's phones navigate with a tab bar of `role="tab"` controls with no links, and keep the rest one level deeper | A destination is also reached by a control of the same name in the phone's own navigation; a phone with no menu that reaches some destinations sends the gap to review | `responsive-tabbar.html`, in Chromium and WebKit |
| The iPhone and the desktop disagreed on the same page | No context set a language, so Chromium asked for the machine's and WebKit for en-US: YouTube served Portuguese to one and English to the other | Every context asks for the machine's locale (`BROWSER_LOCALE`) | Every engine reports the same `navigator.language` |

## The rubric, per failed check

The first full YouTube run scored responsive 10 and the grade D. Five navigation findings of one heuristic check took 75 points; five duplicate ids took 21.5. Two rules caused that, and both contradicted the tool's own model:

- **A heuristic took points.** `QUALITY-MODEL.md` and ADR-0019 say a heuristic never fails, it only goes to review, yet the judge subtracted its findings like any other.
- **Points per occurrence.** A page with many instances of one minor defect scored below a page with one critical defect.

The rubric now reads:

- Each area starts at 100. **Each failed check subtracts once:** the severity weight times the confidence multiplier of its worst incident. How many places show it is reported next to the deduction and ranks the fixes; it does not multiply the loss. Lighthouse scores its accessibility audits the same way: an audit passes or fails whatever the number of failing elements.
- **A check sent to review subtracts nothing.** Its incidents are listed for review, and the fixes list them after every failed check.
- The caps count confirmed critical incidents of failed checks only.
- Everything else stays as ADR-0033 set it: performance from Lighthouse, the area weights, the bands, no grade when over half the weight has no score.

`judge/rubric.ts` holds the numbers in a module with no runtime import, exported as `@agentic-site-validator/engine/rubric`, so the report page prints the weights the judge applies. Each area in the verdict carries its `deductions` (check, severity, confidence, points, incidents, occurrences) and its `reviewIds`; both default to empty, so a stored report from before this change still parses.

On the last YouTube run, with every fix above, the grade is B (85):

- **Responsive** lost 15 for the viewport that stops zooming. Both phones reach 8 % of the desktop's 25 destinations through their tab bar, so the navigation gap is for review.
- **DOM** lost 20: 15 for nested interactive controls, and 5 for duplicate ids in five places.
- **Network** lost 6.5. Its security headers took 5. A third party's media endpoint answered 403 on one load and not the next, so it counts as possible and took 1.5.
- **Performance** scored 60 from Lighthouse.
- **For review:** the cookies set before consent and the search that asks on every keystroke.

## The report shows the arithmetic

The value of the report is in how it shows what was evaluated, how the grade is given and how the fixes are ranked. The page now has:

- **How the grade is computed:** the bands from F to A, each as wide as its range, with the score marked. A table with each area's score, weight and the points it adds, which sum to the score. The rules, with the numbers from `rubric.ts`.
- **Areas:** one card per layer. Each card says what its agent tests and which standards judge it, then counts its checks once over their devices. It shows the ledger: 100, one line per failed check with the points it took, then the score. A check that failed there but counted once under another area, because the two share a cause, says so. Checks for review are listed with no points.
- **Fix first:** says how it is ranked, and marks a fix that is for review.

## Trade-offs (decided by the agent and recorded here)

- **Per check, not per occurrence.** One broken image and thirty broken images cost the same. The count stays visible and ranks the fixes; a graded penalty per occurrence would need a curve with no published basis.
- **Review for a gap the phone may cover deeper.** A run cannot follow a tab into its own page. A phone that reaches none of the desktop's destinations, or misses some with its menu open, still fails.
- **The machine's locale for every context.** A run on a Brazilian machine sees the Portuguese page, as its user would. A per-run language option can come later; consistency across engines could not wait.
- **A tag strip for the raw text.** The length feeds a heuristic, server-rendered or not, with a fourfold margin; an HTML parser dependency would add nothing to that decision.

## Consequences

- Scores on the same results change: the fixture's defects page went from C (79) to B (89), and the report fixture of the web tests was regenerated from a real run.
- The judge's verdict sentences cite the incidents that took points.
