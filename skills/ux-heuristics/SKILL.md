---
name: ux-heuristics
description: Usability review of a rendered page with named heuristics and the signals each one leaves on a page - Nielsen's ten heuristics mapped to observable evidence, response-time limits, conventions visitors expect, target size and distance, choice overload, loading, empty and error states, and deceptive patterns visible on one page. Results are review, never failed. Use when explaining why an interface is hard to use, or judging the states a scenario revealed.
license: Proprietary (see LICENSE)
metadata:
  author: agentic-site-validator
  version: "1.0"
---

# UX heuristics

Heuristics are fallible rules of thumb, so every result here is `review`: a person decides. A review result names the heuristic, shows the evidence and says who it affects. When a standard settles the same point, such as WCAG for a missing label, report the standard instead and leave the heuristic as the explanation.

## Nielsen's ten heuristics, as page evidence

| Heuristic | Signals on a rendered page |
|---|---|
| Visibility of system status | Content that arrives after 1 s with no loading indicator; the current page or section not marked in the navigation (`aria-current` or a distinct style); a search with no result count or empty state |
| Match with the real world | Jargon or internal codes in visible labels; dates, units and currency in another locale's format (`i18n-quality`); icons used against their common meaning |
| User control and freedom | A dialog or overlay with no visible close control, or one that Escape does not close; motion or a carousel that cannot be paused (WCAG 2.2 SC 2.2.2 when it moves for more than 5 s) |
| Consistency and standards | The same component styled two ways on one page; links that look like buttons and buttons that look like text; a logo that does not link to the home page |
| Error prevention | Required fields not marked before submission; inputs whose `type` or `inputmode` does not constrain the value, observed without typing (`forms-audit`) |
| Recognition rather than recall | Placeholders used as the only labels; icon-only controls for uncommon actions; navigation hidden behind a menu on desktop with space to show it |
| Flexibility and efficiency of use | No skip link before long navigation; a site with many pages and no search |
| Aesthetic and minimalist design | Two or more overlays at load (consent, newsletter, chat, app banner); the first screen taken by promotions before the content the page is for |
| Recover from errors | An error message that says neither what happened nor what to do next; a not-found page with no navigation or search |
| Help and documentation | No contact or help link on a store or a form-centric page |

## Response-time limits

From Nielsen's response-time limits: up to 0.1 s feels instant, up to 1 s keeps the flow of thought, and past 10 s attention is lost.

- After a safe action, such as opening a menu or a tab, a visible response later than 0.1 s with no feedback: `review`.
- Content that appears after 1 s with no loading state: `review`.
- A wait past 10 s with no progress indicator: `review`, and the performance agent owns the timing.

## Laws visitors bring with them

- **Jakob's law:** visitors spend most of their time on other sites and expect this one to work the same way. Logo top left linking home, search behind a magnifier icon, cart at the top right of a store. A different convention is a signal, not a defect.
- **Fitts's law:** the time to reach a target grows with its distance and shrinks with its size. A primary action far from the content it acts on, or much smaller than secondary actions: `review`. Minimum sizes are WCAG's (SC 2.5.8), in `responsive-audit`.
- **Hick's law:** decision time grows with the number of choices. A top navigation with more than about ten items at one level: `review`, suggesting grouping.
- Do not cite Miller's "seven plus or minus two" for menu length: it describes short-term memory span, not how many options a menu may show.

## States

A scenario that reveals a state checks what a good one has:

| State | It should | Signal of a gap |
|---|---|---|
| Loading | Reserve the space and show progress | Layout shift when content arrives; a blank area with no indicator |
| Empty | Say why it is empty and offer the next step | A bare "No results"; an empty list with no message |
| Error | Say what happened, in plain words, and how to recover | A status code alone; an English stack trace on a Portuguese page |
| Disabled | Look disabled and say why, when the reason is not obvious | A control that looks active but does nothing |

## Deceptive patterns visible on one page

Report them as `review` with `major` severity when they can mislead a visitor into a choice; name the pattern.

| Pattern | Evidence the run can collect |
|---|---|
| Fake urgency | A countdown that restarts at the same value on the second load (capture B) |
| Fake scarcity | A low-stock count, such as "Only 2 left", that differs between the two loads seconds apart, above all one that rises |
| Preselection | A marketing or newsletter checkbox checked by default; under the LGPD, consent must be a free and unambiguous act (`privacy-signals`) |
| Confirmshaming | A decline option worded to shame, such as "No, I prefer to pay more" |
| Visual interference | The decline or reject option styled far weaker than accept, such as under 3:1 contrast or a text link beside a filled button |
| Disguised ads | Advertising styled as content or navigation without a label |

## How to write it

- Name the heuristic and the evidence: "Recover from errors: the search shows 'Error 500' with no message or next step."
- Say who is affected and when: "visitors who search for an out-of-stock product".
- Recommend the smallest fix: "Show 'No results for …' with links to the main categories."

## References

- Jakob Nielsen (Nielsen Norman Group): [10 Usability Heuristics for User Interface Design](https://www.nngroup.com/articles/ten-usability-heuristics/) and [Response Times: The 3 Important Limits](https://www.nngroup.com/articles/response-times-3-important-limits/).
- Jon Yablonski, Laws of UX: [Jakob's law](https://lawsofux.com/jakobs-law/), [Fitts's law](https://lawsofux.com/fittss-law/), [Hick's law](https://lawsofux.com/hicks-law/) and [Miller's law](https://lawsofux.com/millers-law/).
- Harry Brignull, [Deceptive patterns: types](https://www.deceptive.design/types).
- [WCAG 2.2](https://www.w3.org/TR/WCAG22/): SC 2.2.2 and 2.5.8.
- [LGPD](https://www.planalto.gov.br/ccivil_03/_ato2015-2018/2018/lei/l13709.htm), art. 5, XII: consent as a free, informed and unambiguous act.
