---
name: exploratory-heuristics
description: Gives agents test heuristics to find problems that scripted scenarios miss, within their budget and the safety rules - product elements to cover, consistency oracles, usability heuristics, test design techniques and short charters. Use when planning, when a scenario ends with budget left, or when deciding whether an observation is a problem.
license: Proprietary (see LICENSE)
metadata:
  author: agentic-site-validator
  version: "1.0"
---

# Exploratory heuristics

Scenarios check what we expected to matter. Heuristics are fallible rules of thumb that help find what we did not expect. Use them inside your scenarios and follow-ups, never beyond the safety rules.

## What to cover: product elements

Adapted to a single web page from the product elements of the Heuristic Test Strategy Model:

| Element | Questions for this page |
|---|---|
| Structure | What is it made of? Documents, iframes, shadow roots, fonts, images, scripts, third parties |
| Function | What does it do? Navigation, menus, panels, carousels, search, dialogs |
| Data | What does it show? Prices, dates, counts, names, translations; empty, very long and unusual values |
| Interfaces | What does it talk to? APIs, CDNs, third-party scripts, browser APIs, assistive technology |
| Platform | What does it depend on? Engine, device, pixel ratio, fonts, network conditions |
| Operations | How is it used? On a phone with one hand, with zoom, with a keyboard, in a hurry |
| Time | What changes with time? Lazy loading, timers, autoplay, countdowns, displayed dates, caching |

## Is it a problem? Consistency oracles

A product is suspicious when it is inconsistent with (FEW HICCUPPS):

- **Familiarity:** a pattern of problems seen on other sites, such as a consent banner covering the content.
- **Explainability:** behavior you cannot explain.
- **World:** how the world works, such as an old price lower than the new one or a date that does not exist.
- **History:** earlier observations in this run, such as the first and second loads.
- **Image:** the image the site wants to project, such as broken logos or placeholder text.
- **Claims:** what the page says about itself, such as "4 items" above a list of three.
- **Comparable products:** similar sites, or the competitor URLs the user provided.
- **Users' desires:** what a reasonable visitor wants, such as content not hidden by a sticky header.
- **Product:** the page itself, such as one component that looks different in two places.
- **Purpose:** what the page is for, such as a store whose prices do not render.
- **Statutes and standards:** WCAG, HTML, HTTP, the LGPD.

Name the oracle in the finding. An inconsistency without user impact is `info`.

## Usability: Nielsen's ten heuristics

Visibility of system status · Match between the system and the real world · User control and freedom · Consistency and standards · Error prevention · Recognition rather than recall · Flexibility and efficiency of use · Aesthetic and minimalist design · Help users recognize, diagnose, and recover from errors · Help and documentation.

Use them to explain why a visual or interaction issue matters, for example a search with no empty state fails "Visibility of system status".

## Test design within the budget

- **Boundaries:** the edges, where defects cluster: breakpoints, the narrowest width, the first and last slide or tab, the longest item in a list.
- **Equivalence classes:** one representative per class: one matching search term and one that matches nothing, one card per card template.
- **States:** empty, one, many; loading, loaded, failed.
- **Variation:** the same element across devices, engines and loads.

## Charters

With budget left after your scenarios, run one short charter as a follow-up: "Explore *element* with *technique* to discover *risk*". For example: "Explore the product carousel with boundaries to discover slides that render without images." Record its steps like any follow-up.

## When to stop

Stop when the budget ends, when new observations no longer change your conclusions, or when the remaining risks need actions you may not take. Report what you did not explore.

## References

- [Heuristic Test Strategy Model](https://developsense.com/htsm), version 6.0, James Bach (Satisfice): the product elements.
- [FEW HICCUPPS](https://developsense.com/blog/2012/07/few-hiccupps), Michael Bolton: consistency oracles.
- [10 Usability Heuristics for User Interface Design](https://www.nngroup.com/articles/ten-usability-heuristics/), Jakob Nielsen (Nielsen Norman Group).
