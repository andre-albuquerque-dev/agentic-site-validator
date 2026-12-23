---
name: search-testing
description: Tests site search without ever submitting it - suggestions, instant results and empty states after the executor types two safe terms, the combobox pattern and keyboard support, and the requests made per keystroke. Use when the site profile reports a field classified as search.
license: Proprietary (see LICENSE)
metadata:
  author: agentic-site-validator
  version: "1.0"
---

# Search testing

## Scope

Only what happens while typing: suggestions, instant results and empty states. Results pages that need submission are out of scope ([ADR-0011](../../docs/adr/0011-typing-in-search-fields.md)).

## What the executor does

1. Classifies the field as search, or refuses to type.
2. Types a term taken from the page's navigation, then a term built to match nothing, at 100 ms per character.
3. Moves through suggestions with the arrow keys, closes them with Escape and clears the field.
4. Never presses Enter, never clicks the search button or a suggestion, and types at most two terms per page load and four per run.

You never choose or type terms yourself.

## What to check

### `visual`

- The suggestion panel is visible inside the viewport, not clipped and not covered by a sticky header, on desktop and on the phone.
- Matching text is readable and, where highlighted, highlighted correctly.
- The term that matches nothing produces an empty state that says so and suggests what to do.
- No error text appears, and the page content does not jump.

### `dom`

- The field has an accessible name and is `type="search"`, `role="searchbox"` or inside a search landmark.
- When suggestions appear, the combobox pattern holds: the field has `role="combobox"`; `aria-expanded` turns true when the list opens and false when it closes; `aria-controls` points to a `listbox`; suggestions have `role="option"`; the arrow keys move `aria-activedescendant` or focus; Escape closes the list.
- The clear button has an accessible name.
- The field, the list and its options have resilient locators, or get suggestions.

### `network`

- Requests per term and per character typed. Roughly one request per character means there is no debounce.
- Superseded requests: whether they are cancelled or can arrive out of order.
- Status, latency and size of each suggestions request, and its caching.
- Requests blocked by the safety policy make the search checks `inconclusive`.

## How to judge

| Defect | Default severity |
|---|---|
| Suggestions requests fail | `major` on stores and documentation, where search is a main task; `minor` elsewhere |
| The suggestion list lacks the combobox semantics | `major`: keyboard and screen reader users cannot use it (SC 4.1.2) |
| Suggestions clipped or covered on phones | `major` |
| No empty state | `minor` |
| A request per character without debounce | `minor`; a risk of out-of-order results is `possible` |

A search that responds only after submission is reported as partially covered, never as broken. A field that is not classified as search is skipped and listed in the coverage.

## References

- WAI-ARIA Authoring Practices: [Combobox pattern](https://www.w3.org/WAI/ARIA/apg/patterns/combobox/).
- WHATWG: [the `search` element](https://html.spec.whatwg.org/multipage/grouping-content.html#the-search-element).
- MDN: [`input type="search"`](https://developer.mozilla.org/en-US/docs/Web/HTML/Element/input/search).
