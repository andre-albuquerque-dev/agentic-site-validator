---
name: visual-defect-detection
description: Catalog of visible defects on rendered pages and how to tell each from normal content - broken images, icons and embeds, rendering bugs such as undefined or NaN, encoding errors (mojibake), visible error text in English, Portuguese and Spanish, overlap, clipping and contrast. Use when inspecting a page or screenshot for visual breakage.
license: Proprietary (see LICENSE)
metadata:
  author: agentic-site-validator
  version: "1.1"
---

# Visual defect detection

## Broken media

| Defect | How to detect | Verify before reporting |
|---|---|---|
| Broken `img` | `complete` is true and `naturalWidth` is 0 | After scrolling it into view and an idle period; look up its request on the board |
| Broken `srcset` or `picture` candidate | The request for `currentSrc` failed | Re-check at another pixel ratio |
| Broken CSS background | A failed image request matches an element's computed `background-image` | The element is visible and has a size |
| Missing video poster | The `poster` request failed | The player is visible |
| Missing SVG icon | A `use` element points to a symbol that does not exist, or the sprite request failed | The icon is visible |
| Failed icon font | Empty boxes or ligature words such as "shopping_cart" in icon elements; the font request failed | The font's status in `document.fonts` |

## Rendering bugs in visible text

| Bug | Pattern | Example |
|---|---|---|
| Unresolved values | `undefined`, `null`, `NaN` or `[object Object]` as whole words | "Total: NaN" |
| Template syntax | `{{ … }}`, `${…}`, `{0}`, `%s` | "Hello, {{name}}" |
| Untranslated keys | Dotted identifiers shaped like message keys | `home.hero.title`, `cart.empty_message` |
| Mojibake | UTF-8 read as Windows-1252: `Ã©` for é, `Ã£` for ã, `Ã§` for ç, `â€™` for ’, `â€œ` for “ | "SÃ£o Paulo" |
| Replacement character | `�`, where text in another encoding was read as UTF-8 | "Promo��o" |
| Placeholder text | "Lorem ipsum", "TODO", "TBD" | A heading that reads "TODO" |

Ignore matches inside `pre`, `code`, `kbd` and `samp`, inside form fields, and on pages whose subject is the pattern itself, such as documentation about templates.

## Visible error text

- **Patterns:** "error", "erro", "something went wrong", "algo deu errado", "algo salió mal", "page not found", "página não encontrada", "página no encontrada", "try again", "tente novamente", "intente de nuevo", and status codes such as 404, 500 or 503 next to those words.
- **Strong context:** an element with `role="alert"` or `role="status"`, a live region, error styling, a main heading that is an error, or main content replaced by the message.
- **Weak context:** the words inside long paragraphs of ordinary content. That is content, not an error.

## Layout

- **Overlap:** the boxes of two visible text or interactive elements intersect by more than a few pixels, and neither is an overlay by design, such as a tooltip, badge, dropdown, dialog or sticky header.
- **Clipping:** `overflow: hidden` cuts the content (`scrollWidth` larger than `clientWidth`, or the same for height) with no ellipsis or line clamp.
- **Covered:** the element at the center point of a control, from `elementFromPoint`, is a different, unrelated element.
- **Zero size:** a control that has a label or icon but no width or height.
- **Empty section:** a landmark or headed section with no visible content after the readiness ladder.
- **Broken embed:** an iframe with no size, or a same-origin iframe that shows an error. Cross-origin content cannot be inspected; report only its size and visibility.

## Contrast and text alternatives

- axe-core's `color-contrast` rule applies WCAG 2.2 SC 1.4.3: 4.5:1 for normal text and 3:1 for large text. Results that axe-core marks incomplete, such as text over images, are at most `possible`.
- Images that convey content need a text alternative (SC 1.1.1); decorative images need an empty one.

## What this skill does not judge

How the page looks when nothing is broken: `ui-design-review` has the signals, the criteria of `visual.design` measure them, and the design critic gives an opinion on the images when the user asks for it ([ADR-0043](../../docs/adr/0043-design-grade-and-review.md)).

## References

- MDN: [`HTMLImageElement.naturalWidth`](https://developer.mozilla.org/en-US/docs/Web/API/HTMLImageElement/naturalWidth) and [`HTMLImageElement.complete`](https://developer.mozilla.org/en-US/docs/Web/API/HTMLImageElement/complete).
- W3C Internationalization: [Character encodings for beginners](https://www.w3.org/International/questions/qa-what-is-encoding).
- [WCAG 2.2](https://www.w3.org/TR/WCAG22/): SC 1.1.1 and 1.4.3.
- [axe-core rule descriptions](https://github.com/dequelabs/axe-core/blob/develop/doc/rule-descriptions.md).
