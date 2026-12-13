# ADR-0011: Agents may type in search fields, and never submit

- **Status:** Accepted
- **Date:** 2026-12-13
- **Amends:** [ADR-0009](0009-adaptive-scenario-planning.md), section 5 (safe action vocabulary)

## Context

Search is one of the most used features of stores, documentation sites and news sites. Under [ADR-0009](0009-adaptive-scenario-planning.md), agents could not type anywhere, so search went untested. The maintainer asked that agents type into search fields when they identify one, while keeping the rule that forms are never submitted.

## Decision

### Only fields classified as search

Before any typing, the executor classifies the field. The classification is enforced in code: no skill, brief or model output can override it.

- **Strong signals**, any one of which is enough: an `input` with `type="search"`; an element with `role="searchbox"`; a text field inside a `role="search"` landmark or a [`search` element](https://html.spec.whatwg.org/multipage/grouping-content.html#the-search-element); `enterkeyhint="search"`.
- **Weak signals**, two of which are needed: the field's accessible name, placeholder, `name` or `id`, or its form's `action`, contains a search word in English, Portuguese or Spanish (such as "search", "busca", "buscar", "pesquisa", "pesquisar" or "procurar"); the field's `name` is `q`, `s`, `query` or `search`.
- **Vetoes**, which win over any signal:
  - any `type` other than `text` or `search`;
  - an `autocomplete` token for personal data, such as `name`, `email`, `tel`, `street-address`, `postal-code`, `cc-number`, `bday`, `username`, `current-password`, `new-password` or `one-time-code` ([HTML autofill field names](https://html.spec.whatwg.org/multipage/form-control-infrastructure.html#autofill));
  - a form that also contains a password field or another visible text field;
  - a field inside a cross-origin iframe, or a disabled or read-only field.

### What is typed

- **One term from the page itself:** a single word of 3 to 20 letters, lowercased, taken from the page's navigation labels, such as a category name. If none qualifies, a neutral word in the page's language: "help", "ajuda" or "ayuda".
- **One term built to match nothing,** made of letters only, to check the empty state.
- **Never** personal data, digits, code, markup, special characters or injection payloads. The report lists every typed term and why the field was classified as search.

### How it is typed

- Characters are typed at a human pace (100 ms per character), so debounced suggestions fire as they would for a person.
- The agent may press the arrow keys to move through suggestions and Escape to close them, and then clears the field.
- It **never presses Enter, never clicks the search button and never clicks a suggestion.** Results pages that only appear after submission stay out of scope.
- At most two terms per page load, and four per run.

### Guards

- The network guard from ADR-0009 stays: after the initial load, only `GET`, `HEAD` and `OPTIONS` requests and GraphQL queries go through. A **navigation guard** also aborts any main-frame navigation after the initial load, so a script cannot take the page away while an agent types.
- Some hosted search services take read-only queries over `POST`. While a search scenario types, the guard allows only documented read-only endpoints on documented hosts. The first entry is Algolia's Search API: `POST /1/indexes/{indexName}/query` ([Search an index](https://www.algolia.com/doc/rest-api/search/search-single-index)) and `POST /1/indexes/*/queries` ([Search multiple queries](https://www.algolia.com/doc/rest-api/search/search)), on `{APPLICATION_ID}.algolia.net`, `{APPLICATION_ID}-dsn.algolia.net` and `{APPLICATION_ID}-1.algolianet.com` to `-3.algolianet.com`. Both endpoints require only the `search` permission. A new entry needs the same documentation and a fixture test.
- When the suggestions request is blocked anyway, the search checks become `inconclusive`, with the reason.

## Alternatives considered

- **Submitting search forms that use `GET`.** `GET` is a safe method ([RFC 9110, section 9.2.1](https://www.rfc-editor.org/rfc/rfc9110#name-safe-methods)), so a results page could be validated. Rejected: the maintainer prefers that agents never submit forms, and the results page would leave the single-page scope.
- **Typing in any text field.** Broader coverage, but text could end up in login, contact or checkout forms. Rejected.
- **No typing at all,** the previous rule. Leaves search untested. Replaced by this decision.

## Consequences

- Suggestions, instant results and the requests behind them are validated on any site with a recognizable search field.
- A search that only responds after submission is reported as partially covered, not as broken.
- A search field that is not recognized is skipped and listed in the coverage, never typed into.
- The site may record the typed terms in its search analytics, as it would for any visitor. The terms are neutral and never personal.
