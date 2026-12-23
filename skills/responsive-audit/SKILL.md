---
name: responsive-audit
description: Checks a page across phone, tablet and desktop profiles - horizontal overflow and its cause, zoom, reflow, touch targets, legibility, sticky coverage, navigation parity, image scaling and orientation - and scopes device-specific defects to the width where they start. Use when validating responsiveness or comparing devices.
license: Proprietary (see LICENSE)
metadata:
  author: agentic-site-validator
  version: "1.1"
---

# Responsive audit

## Checks per device

| Check | How | Oracle |
|---|---|---|
| Horizontal overflow | `document.documentElement.scrollWidth` larger than `innerWidth` | Any overflow. The cause is the deepest visible element whose right edge passes the viewport, outside containers that scroll or clip on purpose |
| Viewport meta tag | Parse `meta[name=viewport]` | Present, with `width=device-width`. `user-scalable=no` or `maximum-scale` below 2 blocks zoom (WCAG 2.2 SC 1.4.4) |
| Touch targets | Size of interactive elements on touch profiles | Below 24×24 CSS pixels without an exception fails SC 2.5.8; between 24 and 48 is at most `info` |
| Legibility | Computed size of visible body text on phones | Below 12 px is `minor`, a heuristic rather than a WCAG rule |
| Sticky coverage | Share of the viewport covered by fixed and sticky elements while scrolling | More than 30% on phones sends `responsive.sticky-coverage` to review; a third or more is `major` |
| Navigation parity | Destinations in the desktop navigation compared with the phone menu | A destination missing on phones, and not reachable elsewhere, is `major` |
| Image scaling | Intrinsic size compared with rendered size times the pixel ratio | Far larger wastes bandwidth; smaller looks blurry |
| Orientation | Core checks in landscape on phones and the tablet | Content locked to one orientation fails SC 1.3.4 |

## Width scan

When a defect appears on some devices only, find where it starts:

1. Take the widest failing width and the narrowest passing one.
2. Test the midpoint; keep the half where the result changes.
3. Stop after six steps or when the interval is under 10 pixels, and report the first failing width.
4. Never scan below 320 CSS pixels, the width at which SC 1.4.10 (Reflow) is defined.

## Global or device-specific

- On every device: a global defect. Publish `layout.issue` and let the lead merge it with `visual`.
- On one engine only: name the engine. WebKit emulation is close to Safari but not identical, and emulation reproduces neither browser toolbars nor the operating system.

## False positives

- Intentional scrollers: carousels, wide tables and code blocks inside containers with `overflow-x: auto`.
- Off-canvas menus placed outside the viewport while hidden, which create no scrollable overflow.
- Links inside sentences, which are exempt from SC 2.5.8.
- Elements hidden on phones by design when their destination is reachable another way.

## References

- [WCAG 2.2](https://www.w3.org/TR/WCAG22/): SC 1.3.4, 1.4.4, 1.4.10, 2.4.11 and 2.5.8. Understanding documents for [Reflow](https://www.w3.org/WAI/WCAG22/Understanding/reflow.html) and [Target Size (Minimum)](https://www.w3.org/WAI/WCAG22/Understanding/target-size-minimum.html).
- [axe-core `meta-viewport` rule](https://dequeuniversity.com/rules/axe/4.10/meta-viewport).
- web.dev: [Accessible tap targets](https://web.dev/articles/accessible-tap-targets).
- [Playwright emulation](https://playwright.dev/docs/emulation) and the project's [device matrix](../../docs/DEVICES.md).
