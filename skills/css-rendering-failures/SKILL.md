---
name: css-rendering-failures
description: Frontend causes behind visual and layout defects, each with the signal that reveals it in computed styles and the usual fix - flex and grid items that refuse to shrink, unbreakable strings, 100vw and the scrollbar, stacking contexts and z-index, fixed and sticky positioning traps, truncation that does not truncate, font loading and fallback metrics, oversized srcset candidates, mobile viewport units, content-visibility, dark mode and forced colors. Use when a visual or layout defect needs a root cause and a precise fix.
license: Proprietary (see LICENSE)
metadata:
  author: agentic-site-validator
  version: "1.0"
---

# CSS rendering failures

A finding is worth more with its cause: "the price overflows because the flex item keeps `min-width: auto`; add `min-width: 0`" lets a developer fix it in minutes. Use this catalog after a defect is found, to name the likely cause from computed styles. The cause is an inference: label it *likely* unless the computed styles prove it.

## Layout

| Failure | Signal | Fix |
|---|---|---|
| A flex item will not shrink | The item overflows its flex container; its computed `min-width` is `auto`, so it cannot get narrower than its content | `min-width: 0` on the item, or `overflow: hidden` |
| A grid column will not shrink | A `1fr` track grows past the container with long content, because `1fr` has an automatic minimum | `minmax(0, 1fr)` instead of `1fr` |
| Unbreakable strings | A URL, e-mail address or product code longer than its container; `overflow-wrap` and `word-break` are `normal` | `overflow-wrap: anywhere` on content containers |
| `100vw` and the scrollbar | Horizontal overflow equal to `innerWidth - documentElement.clientWidth` (the scrollbar, about 15 px on desktop) on an element sized `100vw`. Viewport units ignore classic scrollbars | `width: 100%` |
| `overflow-x: hidden` on `html` or `body` | Hides the overflow instead of fixing its cause. Set on both, it makes `body` a scroll container, and `position: sticky` inside it stops working | Fix the overflowing element; where clipping is wanted, `overflow-x: clip`, which creates no scroll container |
| Truncation that does not truncate | `text-overflow: ellipsis` without both `overflow: hidden` and `white-space: nowrap`; or `-webkit-line-clamp` without `display: -webkit-box`, `-webkit-box-orient: vertical` and `overflow: hidden` | Add the missing properties |

## Stacking and positioning

| Failure | Signal | Fix |
|---|---|---|
| `z-index` has no effect | The covered element has the higher `z-index`, but an ancestor creates a stacking context: `transform`, `filter`, `opacity` below 1, `isolation: isolate`, `will-change` of those, `contain: paint`, or a positioned element with a `z-index` | Raise the ancestor's stacking order, or move the element out of it |
| A fixed overlay scrolls with the page or does not cover it | An ancestor with `transform`, `translate`, `rotate`, `scale`, `perspective`, `filter`, `backdrop-filter`, `contain: layout` or `paint`, `content-visibility: auto`, or a `will-change` naming one of them, becomes the containing block of `position: fixed` descendants. A header blurred with `backdrop-filter` that holds a full-screen menu is a common case | Render the overlay as a child of `body` |
| A sticky element does not stick | An ancestor between it and the scroller has `overflow` other than `visible` or `clip`; or no `top` (or other inset) is set; or its parent is no taller than it | Remove the overflow, set the inset, or move the element |

## Fonts

| Failure | Signal | Fix |
|---|---|---|
| Invisible text while fonts load | `@font-face` rules with `font-display: block` or `auto`: text can stay invisible for up to about 3 s | `font-display: swap`, or `optional` for non-essential fonts, and preload the critical font file |
| Layout shift when the web font arrives | Text blocks change height after the font loads; the fallback font's metrics differ | A fallback `@font-face` with `size-adjust`, `ascent-override` and `descent-override` that match the web font |
| Icons as text | An icon font failed and ligature words show (`visual-defect-detection`) | Inline SVG icons |

## Images and media

| Failure | Signal | Fix |
|---|---|---|
| Oversized `srcset` candidate | `srcset` with width descriptors and no `sizes`, so `sizes` defaults to `100vw`: the natural width of `currentSrc` is far above the rendered width times the pixel ratio | A `sizes` attribute that matches the layout |
| Distortion | `object-fit: fill` (the default) with a box of other proportions (`ui-design-review`) | `object-fit: cover` or `contain`, or an `aspect-ratio` on the box |
| Shift when images load | `img` without `width` and `height` attributes or a CSS `aspect-ratio` | Set both attributes; the browser reserves the space |

## Viewport and rendering

| Failure | Signal | Fix |
|---|---|---|
| Bottom content hidden behind mobile toolbars | An element sized `100vh` on phone profiles with content at its bottom edge. On mobile browsers `vh` matches the largest viewport, with toolbars retracted. Emulation shows no toolbars, so this is `review` | `100svh` to fit the smallest viewport, or `100dvh` to follow toolbars |
| Scrollbar jumps on long pages | `content-visibility: auto` without `contain-intrinsic-size`: skipped sections count as zero height until rendered | `contain-intrinsic-size: auto 500px`, or a size near the real one |
| Light controls on a dark page | A dark page background while `color-scheme` computes to `normal`: native inputs, selects and scrollbars render light | `color-scheme: dark`, or `light dark` with styles for both |
| Elements vanish in forced colors | Browsers drop `box-shadow` and gradients and replace author colors, backgrounds included: focus rings drawn as shadows and icons drawn with `mask-image` vanish; icons from `url()` background images keep their colors and can vanish against the forced background | SVG with `currentColor`; `outline` for focus, transparent when needed |

## How to use it

1. Start from the defect and its element: overflow, covered control, clipped text, shift.
2. Read the computed styles of the element and its ancestors up to the scroller; match a row above.
3. Write the cause as likely, with the properties you read: "Likely cause: `.price` is a flex item with `min-width: auto`."
4. Recommend the fix from the row, scoped to the selector. Never recommend `!important` or `overflow: hidden` on `body` to hide a symptom.

## References

- MDN: [Stacking context](https://developer.mozilla.org/en-US/docs/Web/CSS/CSS_positioned_layout/Stacking_context), [Containing block](https://developer.mozilla.org/en-US/docs/Web/CSS/Containing_block), [`position`](https://developer.mozilla.org/en-US/docs/Web/CSS/position), [`min-width`](https://developer.mozilla.org/en-US/docs/Web/CSS/min-width), [`overflow-wrap`](https://developer.mozilla.org/en-US/docs/Web/CSS/overflow-wrap), [`text-overflow`](https://developer.mozilla.org/en-US/docs/Web/CSS/text-overflow), [`font-display`](https://developer.mozilla.org/en-US/docs/Web/CSS/@font-face/font-display), [`size-adjust`](https://developer.mozilla.org/en-US/docs/Web/CSS/@font-face/size-adjust) and [`sizes`](https://developer.mozilla.org/en-US/docs/Web/HTML/Element/img#sizes).
- CSS specifications: [CSS Flexbox, automatic minimum size](https://www.w3.org/TR/css-flexbox-1/#min-size-auto) and [CSS Values 4, viewport-percentage lengths](https://www.w3.org/TR/css-values-4/#viewport-relative-lengths).
- web.dev: [Large, small, and dynamic viewport units](https://web.dev/blog/viewport-units), [`content-visibility`](https://web.dev/articles/content-visibility) and [Best practices for fonts](https://web.dev/articles/font-best-practices).
