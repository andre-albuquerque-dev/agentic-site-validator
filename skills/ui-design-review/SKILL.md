---
name: ui-design-review
description: Visual design review of a rendered page from measurable signals - hierarchy, typography (line length, line height, type scale), color and non-text contrast, links told apart only by color, focus indicators, alignment and spacing, image distortion and blur, dark mode and forced colors - and from the four facets people judge a site by. Use when judging whether a page looks intentional, readable and good, beyond elements that are broken.
license: Proprietary (see LICENSE)
metadata:
  author: agentic-site-validator
  version: "1.2"
---

# UI design review

A page can work and still look careless: five sizes of body text, three near-identical grays, a focus ring that disappears, a photo squashed to fit. A visitor notices in seconds; this skill turns each of those impressions into a measurement with an oracle, and says how the whole page is judged. A rule whose oracle is a heuristic reports `review`, never `failed` ([ADR-0019](../../docs/adr/0019-check-catalog-and-results-model.md)). Report the measured value and the threshold in every result.

## The page as a whole

People tell four things apart when they judge the looks of a website (Moshagen and Thielsch, 2010), and the design grade follows them ([ADR-0043](../../docs/adr/0043-design-grade-and-review.md)):

| Facet | What it asks | Criteria that measure it |
|---|---|---|
| Simplicity | Can a visitor take it in at a glance? | Amount of text, contours of the first screen, room taken by ads, space between texts, alignment, line length |
| Variety | Is there something to look at, and a place to start? | Title against body size, imagery, a main action |
| Color | Do the colors belong together and help to read? | Hues in use, the links' colors, legible text |
| Craft | Was it made with care, and today? | Text size, line height, typefaces, size and style of the controls, sharp and undistorted images, current markup |

Each criterion earns 0 to 100 points on a published scale ([CHECKS.md](../../docs/CHECKS.md#design)), on a desktop and on a phone. None of them fails: under 80 points it asks a person to look. The sections below are the signals behind them, and more that a review can use.

## Hierarchy

| Signal | How to measure | Oracle | Result |
|---|---|---|---|
| One primary message | Visible `h1` elements, and the largest text above the fold | Heuristic: one page, one main message | `review` when there is no `h1`, several visible ones, or the largest text above the fold is not a heading |
| Heading sizes descend | Computed `font-size` of the first visible `h1` to `h4` | Consistency with the page's own structure | `review` when a lower level renders larger than a higher one |
| One primary action | Buttons and button-like links above the fold, grouped by computed background, border and font weight | Heuristic: the distinct item is noticed (isolation effect) | `review` when three or more actions share the strongest style |

## Typography

| Signal | How to measure | Oracle | Result |
|---|---|---|---|
| Line length | Characters on the first full line of body paragraphs, from the text's client rects | Heuristic: 45 to 75 characters reads best (Bringhurst); WCAG 2.2 SC 1.4.8 (AAA) asks for at most 80 | `review` above 90 or below 30 on desktop |
| Line height | Computed `line-height` divided by `font-size` in body paragraphs | SC 1.4.8 (AAA) asks for 1.5 within paragraphs | `review` below 1.3 |
| Body size on desktop | Computed `font-size` of paragraphs | Heuristic: 16 px is the browser default for a reason | `review` below 14 px. Phones belong to `responsive-audit` |
| Type scale | Distinct computed font sizes of visible text, icon fonts excluded | Heuristic: a deliberate scale uses few sizes | `review` with the list when there are more than ten |
| Justified narrow text | `text-align: justify` in columns under 40 characters | Heuristic: uneven word spacing; SC 1.4.8 (AAA) asks for no justification | `review` |
| Long capitals | `text-transform: uppercase` on more than about 40 characters of running text | Heuristic: capitals slow reading | `review` |

## Color and contrast

Text contrast (SC 1.4.3) is in `visual-defect-detection`. This skill covers what axe-core does not settle:

| Signal | How to measure | Oracle | Result |
|---|---|---|---|
| Control boundaries | Contrast of an input's or button's border, or background, against the adjacent color, when that boundary is what shows the control is there | WCAG 2.2 SC 1.4.11: 3:1 for visual information needed to identify components and states | `failed` when no boundary or fill reaches 3:1 and nothing else identifies the control |
| Meaningful icons | Contrast of an icon that carries meaning without text, such as a lone search or close icon | SC 1.4.11 | `failed` below 3:1 |
| Links told by color alone | Links inside running text with no underline, no other style difference, and under 3:1 contrast with the surrounding text | SC 1.4.1, failure technique F73 | `failed` |
| Palette sprawl | Distinct text and background colors; pairs that differ by at most 4 in every RGB channel, such as `#333333` and `#353535` | Consistency with the page's own components: near-duplicates usually mean drift from a design token | `review` with the pairs and where each is used |

SC 1.4.11 exempts disabled controls, and controls the browser draws without author styles: never fail them.

## Focus

| Signal | How to measure | Oracle | Result |
|---|---|---|---|
| Focus visible | For each control the scenario focuses, compare a screenshot of its box, padded by 8 px, with focus and without it; the computed `outline`, `box-shadow`, `border`, `background`, `color` and `text-decoration` explain the change. Move focus only the way the scenario allows; never type | WCAG 2.2 SC 2.4.7 (AA) | `failed` when nothing changes while the control matches `:focus-visible`. When it does not match, as after a click such as the consent banner's, the browser withheld the page's `:focus-visible` styles: `inconclusive` |
| Focus indicator strength | Area and contrast of the change | SC 2.4.13 (AAA): a 2 px perimeter at 3:1 | `review` |
| Focus drawn only with `box-shadow` | `outline-style: none` with a `box-shadow` focus ring | Forced colors mode removes box shadows, so the indicator disappears for those users | `review`; the fix is a transparent outline, which forced colors make visible |

## Alignment and spacing

| Signal | How to measure | Oracle | Result |
|---|---|---|---|
| Near-miss alignment | Left edges of text blocks in one column, clustered within 1 px; clusters 2 to 8 px apart | Heuristic: blocks in one column share a grid line | `review` with the offsets |
| Uneven siblings | Gaps between sibling cards or sections that differ by 1 to 3 px | Consistency with the page's own components | `review` |
| Label proximity | Distance from each form label to its field, compared with the distance to the previous field | Heuristic (proximity): a label sits closer to its own field | `review` when it is closer to the previous one |

## Images

| Signal | How to measure | Oracle | Result |
|---|---|---|---|
| Distortion | Rendered aspect ratio against the natural one, with `object-fit: fill`, on raster images. An SVG with a `viewBox` keeps its proportions unless it sets `preserveAspectRatio="none"` | Consistency with the image's own proportions | `failed` above 3% difference, the tool's tolerance, on a visible content image |
| Blur from upscaling | Rendered width times the device pixel ratio, against the natural width of `currentSrc` | Heuristic: upscaling beyond 1.5 times looks soft | `review` |

## Dark mode and forced colors

When the scenario emulates them (Playwright's `colorScheme` and `forcedColors` options):

- **Dark mode:** text contrast must still pass SC 1.4.3. A page with a dark background whose `color-scheme` stays `normal` renders native controls and scrollbars light: `review`.
- **Forced colors:** browsers drop box shadows and gradients and replace author colors, backgrounds included. Focus rings drawn as box shadows vanish, and so do icons drawn with `mask-image` over a background color; icons from `url()` background images keep their own colors and can vanish against the forced background. Report what vanished as `review`, and the fix: SVG icons with `currentColor`, outlines instead of shadows.

## How to write it

- Lead with the impact: "Body text runs 120 characters per line on desktop, which makes long reading tiring", then the measurement and the oracle.
- One finding per signal, not one per element: "14 links in the article body differ from text by color only (1.6:1)".
- A finding never judges taste. A bold palette or an unusual layout is not a defect; inconsistency with the page's own system is a signal, and a failed standard is a defect. How good the page looks is told by the design grade, with the measure or the opinion behind it.

## References

- [WCAG 2.2](https://www.w3.org/TR/WCAG22/): SC 1.4.1, 1.4.3, 1.4.8, 1.4.11, 2.4.7 and 2.4.13; [failure technique F73](https://www.w3.org/WAI/WCAG22/Techniques/failures/F73) and Understanding [Non-text Contrast](https://www.w3.org/WAI/WCAG22/Understanding/non-text-contrast.html).
- Robert Bringhurst, *The Elements of Typographic Style*: 45 to 75 characters as the comfortable line length.
- Moshagen and Thielsch, [Facets of visual aesthetics](https://www.uni-muenster.de/OWMS/uploads/drafts_thielsch/pdf/moshagen_2010.pdf), 2010: simplicity, variety, color and craft.
- Reinecke et al., [Predicting users' first impressions of website aesthetics](https://kgajos.seas.harvard.edu/papers/reinecke13aesthetics.pdf), CHI 2013: visual complexity weighs more than color.
- MDN: [`forced-colors`](https://developer.mozilla.org/en-US/docs/Web/CSS/@media/forced-colors) and [`color-scheme`](https://developer.mozilla.org/en-US/docs/Web/CSS/color-scheme).
- Playwright: [emulation options](https://playwright.dev/docs/emulation), including `colorScheme` and `forcedColors`.
