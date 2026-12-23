---
name: conversion-blockers
description: What keeps a visitor of a store or landing page from acting, as signals one run measures on each device - the primary action outside the first screen, overlays that cover the content at load, several actions styled as primary, action labels that do not say what happens, and messages with no next step. Every result is review, never failed, and names its source - Nielsen Norman Group research, Google Search Central, WCAG 2.2 or the laws of UX. Use on store and landing pages, when explaining why a page may lose visitors before they act.
license: Proprietary (see LICENSE)
metadata:
  author: agentic-site-validator
  version: "1.0"
---

# Conversion blockers

The tool cannot see conversion rates, run experiments or know the owner's goals, so it reports blockers, never optimizations. Every result here is `review`, with its signal and its source. A failed standard, such as contrast, target size or a covered control, is reported by its own check; this skill explains what it costs a store or a landing page.

## The primary action

The primary action is the control that does what the page is for: add to cart, buy, start, sign up, contact. Find it in the element inventory by its role and accessible name, as the most prominent control of its kind.

| Signal | Source | Result |
|---|---|---|
| The primary action starts below the first screen on a device | Nielsen Norman Group: 57% of viewing time goes to the first screen, 17% to the second | `review`, naming the devices |
| Two or more controls styled as primary in the first screen | Hick's law: more choices, slower decisions (`ux-heuristics`) | `review` |
| An action label that does not say what happens, such as "Submit", "OK" or "Click here" | A label starts with a verb and names the outcome, such as "Add to cart" | `review`; a link whose purpose its text and context do not tell fails WCAG 2.2 SC 2.4.4, which `dom` reports |

## Overlays at load

- A full-page overlay, or a dialog that covers most of a phone's first screen before the visitor does anything: `review`. Google Search Central says intrusive interstitials and dialogs make content hard to reach and may hurt search performance, and recommends a banner instead.
- Overlays the law requires, such as a consent banner or an age check, are not blockers. Judge a consent banner only by `privacy-guard` and by the deceptive patterns in `ux-heuristics`.
- How much of each phone's screen fixed elements cover is measured by `responsive` (`responsive.sticky-coverage`): use its numbers, never an estimate.

## Messages

- An error or an empty state says what happened, why, and what to do next (`ux-heuristics`). A dead end on a store, such as "No results" with no way back to the categories, is `review`.
- A confirmation names the action and its consequence: "Remove 3 items?" rather than "Are you sure?".

## Speed, as context

Slow pages lose visitors before the first click: in Vodafone's A/B test, the landing page with a 31% better LCP sold 8% more. Timing belongs to `performance`. Cite a study like this one only to explain a finding's impact, never as a forecast for this site.

## Do not report

- Taste: colors, layouts, tone and images.
- Advice that needs an experiment, such as "a green button converts better".
- Features the page may not need, such as chat, testimonials or a newsletter.
- Anything that needs data the run does not have: traffic, conversion rates, the owner's goals.

## References

- Nielsen Norman Group, [Scrolling and attention](https://www.nngroup.com/articles/scrolling-and-attention/), 2018.
- Google Search Central, [Avoid intrusive interstitials and dialogs](https://developers.google.com/search/docs/appearance/avoid-intrusive-interstitials).
- [WCAG 2.2](https://www.w3.org/TR/WCAG22/#link-purpose-in-context), SC 2.4.4.
- web.dev, [Vodafone: a 31% improvement in LCP increased sales by 8%](https://web.dev/case-studies/vodafone), 2021.
- Jon Yablonski, Laws of UX: [Hick's law](https://lawsofux.com/hicks-law/).
- Adapted from [`cro` and `popups`](https://github.com/coreyhaines31/marketingskills/tree/913b9028f339/skills) (coreyhaines31/marketingskills, MIT) and [`ux-copy`](https://github.com/anthropics/knowledge-work-plugins/tree/f25a35d97b8f/design/skills/ux-copy) (anthropics/knowledge-work-plugins, Apache-2.0): what a page review looks at first, and how action labels and messages are worded.
