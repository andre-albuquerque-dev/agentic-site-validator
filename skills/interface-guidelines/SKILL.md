---
name: interface-guidelines
description: Observable interface rules for a rendered page - accessible names, focus and sticky elements, forms seen without filling them, motion, long content and empty states, layout stability, touch, locale and interactive states. Adapted from the Vercel Web Interface Guidelines for pages whose source code is not available. Use when judging interface quality on any device.
license: Proprietary (see LICENSE)
metadata:
  author: agentic-site-validator
  version: "1.0"
---

# Interface guidelines

These rules are adapted from the Vercel Web Interface Guidelines, which review source code. Only the rules that can be observed on a rendered page were kept: in the DOM, the accessibility tree, computed styles, the network or behavior after a safe action.

## Names and roles

- Icon-only buttons and links have an accessible name.
- Images that convey content have `alt` text; decorative images have `alt=""` and decorative icons `aria-hidden="true"`.
- Actions are `button` elements; navigation uses `a` with `href`. A clickable `div` or `span` without a role and keyboard access is a defect.
- Headings form a hierarchy. Pages with long navigation offer a skip link to the main content.
- Messages that appear later, such as toasts, live in an `aria-live` region.

## Focus and sticky elements

- Sticky headers, footers and overlays do not cover the focused element (WCAG 2.2 SC 2.4.11) or the target of an in-page link. `scroll-margin-top` or `scroll-padding-top` fixes the latter.

## Forms, observed without filling them

- Every control has a visible label or an accessible name. A placeholder is not a label.
- Inputs use the type and `inputmode` that match their purpose, and `autocomplete` tokens where the purpose is known (SC 1.3.5).
- A checkbox or radio button and its label share one hit target.

## Motion

- Motion that starts automatically, lasts more than five seconds and appears next to other content can be paused, stopped or hidden (SC 2.2.2).
- Motion respects `prefers-reduced-motion`.
- A computed `transition-property: all` is a performance smell, reported as `info`.

## Content

- Containers handle long content with wrapping, an ellipsis or a line clamp, never with silent clipping.
- Empty lists and searches without results explain what happened and what to do next.
- Error messages say what happened and how to recover.
- Content that loads late shows a loading state.

## Layout stability and media

- Images have `width` and `height` attributes, or an aspect ratio, so the layout does not shift when they load.
- Images below the fold load lazily; the main image above the fold does not.
- A large animated GIF where a video would be much lighter is worth reporting.

## Touch and layout

- Zoom is not disabled (`user-scalable=no`, `maximum-scale=1`).
- There is no unintended horizontal scrolling.
- Full-bleed layouts on phones respect safe areas: `viewport-fit=cover` comes with `env(safe-area-inset-*)` padding.
- Touch targets meet WCAG 2.2 SC 2.5.8.

## Locale

- Dates, numbers and currency follow the page's language (`i18n-quality`).
- Brand names and code tokens that must not be translated carry `translate="no"`, reported as `info`.

## Interactive states

- Links and buttons change visibly on hover. Hovering is a safe action: compare the computed styles before and after.
- Disabled controls look disabled.

## Copy

With Claude, note vague button labels, such as "Continue" where "Save address" is meant, as `info`.

## How to judge

Failures that map to WCAG follow the severities in `defect-reporting`, such as `major` for unlabeled controls. Style rules without a demonstrated impact are `info`. Explain usability issues with the name of the Nielsen heuristic they break.

## References

- [Web Interface Guidelines](https://github.com/vercel-labs/web-interface-guidelines/tree/434b7f91364665f2f733b310ec54809bf8f37937) (Vercel, MIT): the source of the rules adapted here.
- [WCAG 2.2](https://www.w3.org/TR/WCAG22/): SC 1.3.5, 2.2.2, 2.4.11 and 2.5.8.
- [10 Usability Heuristics for User Interface Design](https://www.nngroup.com/articles/ten-usability-heuristics/), Jakob Nielsen.
