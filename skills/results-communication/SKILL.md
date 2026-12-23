---
name: results-communication
description: How the verdict and the report summary reach people who did not run the tool - the answer first, plain language as ISO 24495-1 defines it, the visitor's experience before the technical cause, numbers with units, thresholds and denominators, five fixes ranked by the points they give back with who usually makes each one, and what the run could not check. Gives the same facts three readings, for the owner, for design and content, and for engineering, without adding claims. Use when writing the verdict, the summary or the top fixes.
license: Proprietary (see LICENSE)
metadata:
  author: agentic-site-validator
  version: "1.1"
---

# Results communication

A report works only if its reader can act on it. The facts come from the report, each with the finding or incident ID behind it (`agents/judge.md`); this skill decides how they are said and in what order.

## The answer first

Busy readers decide from the first lines, so open with what they came for:

1. Both grades, technical and design, or the reason there is none, and what they mean for a visitor.
2. The problem that takes the most points, in the visitor's terms.
3. What to fix first, and the grade it leads to.
4. For a team about to release, the recommendation, *ready*, *ready with risks*, *not ready* or *not assessed*, with its main reason. It plays the part of a status report's green, amber and red.

Then the details, the most important first, as in an inverted pyramid.

## Plain language

ISO 24495-1:2023 defines plain language by its result: readers find what they need, understand it and can use it.

- **What happens, why it matters, how to fix it,** in that order, for every problem. The selector, the tag and the request come last, for whoever will fix it.
- **The visitor first, the cause second.** "Shoppers on iPhones cannot reach the Buy button" comes before "a fixed banner, `div.promo`, covers 38% of the screen".
- **Short sentences in the active voice,** one idea each.
- **One name for one thing.** Use the report's terms, such as check, finding, incident, `confirmed`, `likely` and `possible`, the same way everywhere, and define each once. Spell out a standard's name, such as WCAG or LCP, the first time.
- **No hedging.** Uncertainty is said once, as the confidence of the evidence.
- **The standard in a few words.** It says on whose authority something is a problem. It is a source, not the explanation.
- **The reader's language.** The report is written in Portuguese and in English ([ADR-0044](../../docs/adr/0044-a-report-for-the-owner-of-the-site.md)).

## Numbers

- A unit, and the threshold with its source: "LCP 4.8 s at the lab median (good: 2.5 s or less, Core Web Vitals)".
- A rate with its numerator and denominator: "3 of 41 images fail to load", never a bare percentage.
- Lab numbers labeled as lab numbers. A lab score never becomes a field verdict (`quality-measurement`).

## Fixes

The five fixes that give back the most points:

- what to change, and where: a selector, a URL, a header;
- who usually makes it: content, design, front end, back end or infrastructure;
- why it ranks there: how many visitors it reaches, how badly, and how sure the evidence is.

Give effort only when the evidence shows it, such as a header against a redesign, and label it as an estimate.

## Three readings of the same facts

| Reader | Wants to know | Lead with | Leave out |
|---|---|---|---|
| Owner or manager | How good is it, and what do I ask to be fixed first? | Both grades, and the problems by their effect on visitors | Selectors, requests, stack traces |
| Design and content | What visitors see and read | The design criteria, then visual, usability and content problems, with the devices | Protocol details |
| Engineering | What to fix, and how to reproduce it | Evidence, reproduction steps and references | General advice |

Each reading filters and orders the same incidents. None adds a claim, a number or a judgment that the others lack.

## Impact and honesty

- **Business impact only from a cited study, labeled as context,** never as a forecast for this site: "in Vodafone's A/B test, a 31% better LCP brought 8% more sales". Never estimate revenue.
- **What could not be checked goes in the summary,** not at the end. An `inconclusive` area is not a pass, a `review` result is worth a look but is not a defect, and a blocked page is not a broken one.

## References

- ISO, [ISO 24495-1:2023, Plain language, Part 1: Governing principles and guidelines](https://www.iso.org/standard/78907.html).
- Nielsen Norman Group, [Inverted pyramid: writing for comprehension](https://www.nngroup.com/articles/inverted-pyramid/).
- GOV.UK, [Writing for GOV.UK](https://www.gov.uk/guidance/content-design/writing-for-gov-uk).
- ISO/IEC/IEEE 29119-3:2021, the test completion report (`test-fundamentals`).
- web.dev, [Vodafone: a 31% improvement in LCP increased sales by 8%](https://web.dev/case-studies/vodafone), 2021.
- Adapted from [`status-report`](https://github.com/anthropics/knowledge-work-plugins/tree/f25a35d97b8f/operations/skills/status-report) and [`ux-copy`](https://github.com/anthropics/knowledge-work-plugins/tree/f25a35d97b8f/design/skills/ux-copy) (anthropics/knowledge-work-plugins, Apache-2.0): the headline first, risks told early, and one term for one thing.
