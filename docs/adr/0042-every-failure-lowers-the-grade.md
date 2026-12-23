# ADR-0042: Every failure lowers the grade, and a page cannot break its own measurement

- **Status:** Accepted
- **Date:** 2026-12-22
- **Builds on:** [ADR-0019](0019-check-catalog-and-results-model.md) (checks and results), [ADR-0033](0033-judge-scores-by-code.md) (the judge scores by code)
- **Changes:** [ADR-0037](0037-real-site-audit-and-rubric-per-check.md) and [ADR-0040](0040-low-coverage-grade-and-claude-in-the-server.md) (the rubric), [ADR-0017](0017-capacity-escalation-after-limit-failures.md) and [ADR-0020](0020-resource-aware-admission.md) (the memory ceiling), [ADR-0025](0025-adaptive-lab-runs.md) (Lighthouse's wait)

## Context

The maintainer ran the tool on a page they know to be bad: the old sign-in page of a university's academic system. The report gave it an A, 92 of 100, next to five failed checks, and the `responsive` agent had no result at all. Its look was never judged; that is [ADR-0043](0043-design-grade-and-review.md).

**Why the grade was high.** Each area had a weight, so a serious failure only took points inside its area. The grade had a cap for critical incidents, but no check in the catalog is critical. A check sent to review took nothing. An area that did not run left the average instead of lowering it.

**Why an agent disappeared.** The page loads Prototype.js 1.6, which replaces `Array.prototype.reduce` and other built-ins of the browser with versions of its own. A measurement that runs inside the page used `reduce` and got a value that was not a number. The agent contract refused it, as it refuses a bug, and every result of the agent went with it.

Two more ways to lose an agent showed up while checking the fix on other sites:

- **Memory.** The states of a live session share the same capture, and redaction copied it once for each of them. The process went past its ceiling, and the next agent was refused.
- **Time.** Lighthouse waited 45 seconds for a request whose answer the page never reads. Two runs on each preset outlasted the agent's budget.

## Decision

### One technical score, from which every failure takes a share

The score starts at 100. Each check that failed takes a share of what is left:

| Severity | Share |
|---|---|
| Critical | 35% |
| Major | 11% |
| Minor | 4% |
| Info | nothing: it is a suggestion |

- **Confidence** scales the share: confirmed takes all of it, likely 0.6, possible 0.3.
- **A check sent to review** takes 0.3 of its share. It may be a false alarm or sit between good and poor, so it costs less, but it costs.
- **More defects of the same check** take a quarter of their share each: the same cause again, not a new one.
- **A defect that several checks saw** is one incident and counts once, in the check of its root cause.
- **The score is rounded down,** so it never reads better than the evidence.

Shares multiply instead of adding up. Every failure lowers the grade whatever came before it, a pile of small ones does not hide a serious one, and a bad page can still be told from a worse one. The report shows how many points each check took, and they add up to what is missing from 100.

There are no areas or weights in the grade any more. Areas still group the results.

### What was not checked holds the grade back

ADR-0040's limits stay: under 0.8 of the results concluded, the grade goes no higher than B, and under 0.5 there is none. An agent without a result now counts too: one is enough to hold the grade at B, and with four of the six there is no grade. A grade held at B shows at most 89, so the letter and the number never disagree.

### Reports saved before this are graded again

A stored report of version 1 is graded by these rules from the same evidence when it is opened, and says which grade it had. Its file does not change.

### Measurements use the browser's own built-ins

Before any script of the page runs, the tool keeps a copy of the built-ins its measurements use (`browser/natives.ts`). Each measurement runs with that copy in place, and the page gets its own versions back before any of its scripts runs again. A measurement that has to wait, such as for a scroll to settle, gives the page its versions back while it waits.

### An error in one check costs that check

- A value the contract refuses makes its check inconclusive, with the reason, and the agent goes on. The agent's steps keep the detail for a developer.
- A failing measure always has evidence. When nothing on the page can be named, as when Lighthouse finds a page slow and points at no element, the measure and its limit are the evidence. Without it the contract would refuse the failure, and the grade would not fall.
- An agent that still fails keeps what it had already proved. Each check it had planned and did not reach is inconclusive with the agent's reason, so the coverage shows the gap and the grade is held back.

### No area is left out over memory or a slow request

- **Redaction** visits an object shared by several parts once, and keeps it shared.
- **Past the memory ceiling, an agent waits** for the others to end, and the last one starts all the same: the memory is about to be given back. No agent starts only when the process is past the highest ceiling it may have, both raises included. The wait is a step, `capacity.ceiling`.
- **Lighthouse waits up to 30 seconds** for a page to load, instead of 45, and a run that waited that long is not repeated: the next one would wait too.

## What changes in practice

The same evidence, graded by the old rules and by these. The runs are from December 2026:

| Page | Before | Now |
|---|---|---|
| GOV.UK | 98 A | 91 A |
| example.com | 99 A | 87 B |
| MDN | 99 A | 84 B |
| GitHub | 90 A | 71 C |
| Berkshire Hathaway | 95 A | 67 D |
| Hacker News | 94 A | 62 D |
| Stripe | 89 B | 60 D |
| The maintainer's report, without `responsive` | 92 A | 59 F |
| The same page, with the six agents | 91 A | 47 F |

## Alternatives considered

- **Fixed points for each failure.** A page with many defects reaches zero, and the grade stops telling a bad page from a worse one. Rejected.
- **The old areas, with a cap for serious failures.** The cap hides what is under it: the second serious failure would cost nothing. Rejected.
- **Nothing for a check to review, as before.** The maintainer asked that every failure, whatever its severity, lower the grade. Rejected.
- **Run the measurements in an isolated world,** where the page cannot reach the built-ins. Playwright has no public way to do it. Rejected.
- **Stop using the built-ins that old libraries replace.** The list has no end, and the next measurement would forget it. Rejected.

## Consequences

- Grades are lower than before on the same page, and an A now means that almost nothing failed.
- The shares are a judgement, not a published formula. They sit in `judge/rubric.ts`, and the report prints them.
- A new measurement inside a page goes through `browser/natives.ts`. `replaced-natives.test.ts` compares what captures and live sessions read on pages with and without the replaced built-ins.
