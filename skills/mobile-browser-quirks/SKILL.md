---
name: mobile-browser-quirks
description: How mobile browsers differ from desktop and from Playwright's emulation, and what each difference breaks - input zoom on iOS, zoom blocking, viewport units and toolbars, safe areas, hover-only menus on touch screens, orientation locks, text spacing and text size adjustment, and the limits of emulation that must never become findings. Use when a responsive check depends on mobile behavior, or to tell an emulation limit from a site defect.
license: Proprietary (see LICENSE)
metadata:
  author: agentic-site-validator
  version: "1.0"
---

# Mobile browser quirks

Playwright emulates a phone's viewport, pixel ratio, touch and user agent, with WebKit for Apple devices. It does not emulate the browser around the page: toolbars, the on-screen keyboard, operating system settings. This skill lists the mobile behaviors that break pages, how to see each one from the page, and what emulation cannot show.

## Behaviors that break pages

| Quirk | Where | Signal on the page | Result and fix |
|---|---|---|---|
| Zoom on focus | iOS Safari zooms in when a form control with a computed `font-size` under 16 px gets focus, and leaves the page zoomed | A visible `input`, `select` or `textarea` under 16 px on an iPhone profile | `review`, `minor`: the computed style is a fact, but emulation does not zoom, so the effect is inferred. Fix: 16 px or more for form controls, never `maximum-scale=1` |
| Zoom blocked | `user-scalable=no` or `maximum-scale` below 2 in the viewport meta tag | Parse the tag (`responsive-audit`) | `failed` under WCAG 2.2 SC 1.4.4. iOS Safari has ignored it since iOS 10, but Chrome on Android honors it, so it still blocks zoom for many visitors |
| Hidden behind toolbars | Mobile browsers size `100vh` to the largest viewport, with toolbars retracted | An element sized `100vh` whose content reaches its bottom edge | `review`: emulation has no toolbars. Fix: `100svh` or `100dvh` (`css-rendering-failures`) |
| Notch and home indicator | `viewport-fit=cover` in the viewport meta tag draws the page under them | `viewport-fit=cover` with no stylesheet rule that uses `env(safe-area-inset-…)` | `review`. In emulation the insets are 0, so computed padding cannot show it |
| Hover-only menus | Touch screens have no hover. Mobile browsers emulate it on a tap, each in its own way, so a submenu that opens only on `:hover` may be unreachable | On a touch profile, a navigation item whose submenu appears on hover and has no toggle that opens it on a click | `review`, `major` when the submenu holds destinations that are not reachable another way. Fix: a disclosure button for each submenu (`semantic-html-aria`). Check `matchMedia('(hover: none)')` and `('(pointer: coarse)')` in the page before relying on them |
| Orientation lock | Content shown in one orientation only | A "rotate your device" overlay, or content rotated with a CSS transform inside an orientation media query | `failed` under SC 1.3.4, unless one orientation is essential |
| Text spacing | Visitors override spacing with their own styles | With the scenario's permission to override styles: line height 1.5, paragraph spacing 2em, letter spacing 0.12em, word spacing 0.16em, then look for clipped or overlapping text | `failed` under SC 1.4.12 when content or function is lost |
| Text inflation | Mobile browsers may enlarge small text, as iOS Safari does in landscape | `-webkit-text-size-adjust` or `text-size-adjust` set to `none` | `info`: `none` turns inflation off entirely; `100%` keeps the size predictable |
| Tap delay | Without `width=device-width`, browsers render at about 980 px and may wait about 300 ms to tell a tap from a double-tap zoom | No viewport meta tag, or one without `width=device-width` | Already a `responsive-audit` failure; mention the delay as part of the impact |

## What emulation cannot show

Never report these as defects. If the user needs them checked, say so in coverage as "needs a real device":

- browser toolbars appearing and retracting, and the bottom address bar of recent Safari versions;
- the on-screen keyboard covering fixed elements, and how the viewport resizes for it (the `interactive-widget` viewport key controls this in Chrome);
- operating system text size, such as Dynamic Type on iOS or the font size setting on Android;
- Safari-only features and bugs: WebKit in Playwright is close to Safari, not identical;
- the precision of a real finger: target sizes are judged against WCAG's numbers (SC 2.5.8), not against a simulated tap.

## Device-specific or global

- Present on every phone: a phone layout defect; compare with the tablet before calling it mobile-only.
- Present on WebKit phones only: name WebKit, and keep the confidence at `likely` unless the cause is a documented WebKit behavior.
- Present on one width only: find where it starts with the width scan in `responsive-audit`.

## References

- [WCAG 2.2](https://www.w3.org/TR/WCAG22/): Understanding [Resize Text](https://www.w3.org/WAI/WCAG22/Understanding/resize-text.html), [Orientation](https://www.w3.org/WAI/WCAG22/Understanding/orientation.html) and [Text Spacing](https://www.w3.org/WAI/WCAG22/Understanding/text-spacing.html).
- MDN: [`<meta name="viewport">`](https://developer.mozilla.org/en-US/docs/Web/HTML/Reference/Elements/meta/name/viewport), [`env()`](https://developer.mozilla.org/en-US/docs/Web/CSS/env), [`hover`](https://developer.mozilla.org/en-US/docs/Web/CSS/@media/hover), [`pointer`](https://developer.mozilla.org/en-US/docs/Web/CSS/@media/pointer) and [`text-size-adjust`](https://developer.mozilla.org/en-US/docs/Web/CSS/text-size-adjust).
- web.dev: [Large, small, and dynamic viewport units](https://web.dev/blog/viewport-units).
- Chrome for Developers: [300ms tap delay, gone away](https://developer.chrome.com/blog/300ms-tap-delay-gone-away).
- CSS-Tricks, a widely cited practice note: [16px or larger text prevents iOS form zoom](https://css-tricks.com/16px-or-larger-text-prevents-ios-form-zoom/).
- [Playwright emulation](https://playwright.dev/docs/emulation).
