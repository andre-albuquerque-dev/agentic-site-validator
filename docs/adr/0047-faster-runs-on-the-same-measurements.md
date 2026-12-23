# ADR-0047: A run gets faster by never measuring the same thing twice

- **Status:** Accepted
- **Date:** 2026-12-22
- **Amends:** [ADR-0017](0017-capacity-escalation-after-limit-failures.md) (what a second attempt redoes), [ADR-0018](0018-capture-once-analyze-many.md), section 3 (when a load's turn ends)

## Context

Two waits of a slow run bought no evidence:

1. **A second attempt started from zero.** An agent that ran out of time got 30% more of it and repeated every lab run and live session it had already finished. On a heavy page, `performance` spent its whole first budget and then paid for the same runs again. A run left over from the first attempt could also still be loading beside the new one, which distorts both.
2. **A load kept its turn while its page was only being read.** The limit of two loads at once protects the site, but a turn ended after the measurements, long after the page had stopped asking the site for anything.

The maintainer asked for speed with no loss of precision, so shorter waits and fewer runs were out.

## Decision

1. **An agent's finished measurements survive its attempts** (`orchestrator/kept-captures.ts`). The next attempt gets back the finished lab runs, in order, and the finished live sessions, by name. A lab run still going is waited for instead of doubled. What could not be had is never kept, so it is tried again.
2. **A load's turn ends when its page has settled:** loaded, scrolled through and with its consent banner answered. The next load may start while the settled page is read. A page that meets an obstacle keeps its turn to the end. There are still at most two pages loading, 250 ms apart, and the browser pool still limits how many stay open.

What did not change: the number of lab runs, the median, what counts as quiet or stable, the screens scrolled and every threshold.

## What it gained

Whole runs of the version before and of this one, one after the other on the same machine:

| Page | Before | Now | Checks with the same result |
|---|---|---|---|
| A heavy site, first pair | 434 s | 292 s | 182 of 183 |
| The same, second pair | 372 s | 274 s | 183 of 183 |
| A news portal | 516 s | 403 s | see below |
| A light login page | 38 s | 35 s | every technical one |

- The one difference on the heavy site was a largest paint close to its limit. It also changed between the two runs of the version before.
- The portal changes its content and ads at every load, so four of its technical checks changed. Its responsiveness checks, which ran out of time before, now finish.
- The counts leave out `visual.ads`, which is new. On the portal and on the login page, some design results changed because their scales did, in the same version ([ADR-0048](0048-design-scales-from-popular-sites.md)).

## Alternatives considered

- **Shorter waits for quiet and lazy content.** They save seconds on every page and lose late content on some. Rejected.
- **Fewer performance runs.** They already repeat only when a result is close to a limit ([ADR-0025](0025-adaptive-lab-runs.md)). Rejected.
- **More loads at once.** Faster, at the site's expense. Rejected.

## Consequences

- The gain shows on slow pages, where agents ran out of time. A light page takes about the same.
- A live session needs a name in `keep` to survive an attempt.
- A later attempt may mix measurements made up to a few minutes apart, as one long attempt already did.
