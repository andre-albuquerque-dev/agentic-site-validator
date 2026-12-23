---
name: console-triage
description: Normalizes, groups and explains browser console entries - uncaught exceptions, rejected promises, CORS, Content Security Policy, mixed content, hydration errors, development builds in production and third-party noise - and separates first-party problems from noise. Use when analyzing console output from a page load or after interactions.
license: Proprietary (see LICENSE)
metadata:
  author: agentic-site-validator
  version: "1.0"
---

# Console triage

## Normalize and group

- Replace numbers, hexadecimal IDs, UUIDs, query strings and quoted values with placeholders, then group by normalized message and source file.
- Count occurrences instead of listing them, and keep when the first and last occurred.
- The source URL's registrable domain decides first party or third party. Inline scripts are first party.

## What entries usually mean

| Entry | Usually means | Confirm with |
|---|---|---|
| `TypeError: Cannot read properties of undefined` | Code expects data that is missing, often because an API failed or changed shape | API errors on the board around the same time |
| `ReferenceError: x is not defined` | A script failed to load or loaded out of order | A failed script request |
| `Uncaught (in promise)` | An asynchronous operation failed without a handler | A failing request |
| `Failed to load resource` with a status | A missing or failing resource | The network finding; do not report it twice |
| `blocked by CORS policy` | The API does not allow the page's origin | The request and its `Access-Control-Allow-Origin` header |
| `violates the following Content Security Policy directive` | CSP blocked a resource; under `Content-Security-Policy-Report-Only` it was only reported | The response headers |
| `Mixed Content` | An HTTP resource on an HTTPS page, blocked or upgraded | The request's scheme |
| Messages starting with "Hydration failed", or mentioning a hydration mismatch | The server and client rendered different content; content can flicker and handlers may not attach | `console.hydration`, and the server HTML compared with the rendered text |
| React warnings such as the missing `key` warning | React emits them only in development builds, so a development build is deployed, heavier and slower | The framework fingerprint |
| Deprecation messages | Behavior that browsers will remove | None needed |
| Failed source maps | Missing debugging files; no effect on visitors | None needed |
| Errors from analytics, advertising or chat scripts | The vendor's problem, unless the feature it provides breaks | Whether a visible feature is affected |

## Confirm

- Persistent: appears on two loads. Intermittent: one load only, at most `likely`.
- An error after an interaction is confirmed by replaying that interaction in a fresh context.
- An error repeated many times per second is a loop that drains CPU: `major`.

## Explain each group

For every group, write what it means in plain language, the likely cause (labeled as likely), the fix, and a reference.

> **Uncaught TypeError in `checkout.js` after opening the cart drawer (5 occurrences)**
> The script reads a property of a value that does not exist. Likely cause: the cart request failed (board: req-17, HTTP 500), so the drawer renders without data. Fix: handle the failed request and show an error state. Reference: MDN, "TypeError: cannot read properties".

## Privacy

Messages can carry tokens, e-mail addresses and user IDs. Quote them redacted and cut to what identifies the problem. Never quote the contents of logged objects. Keep at most the top three stack frames, with file names and positions only.

## References

- MDN: [JavaScript error reference](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Errors), [CSP](https://developer.mozilla.org/en-US/docs/Web/HTTP/CSP), [CORS](https://developer.mozilla.org/en-US/docs/Web/HTTP/CORS) and [Mixed content](https://developer.mozilla.org/en-US/docs/Web/Security/Mixed_content).
- Chrome DevTools: [Issues panel](https://developer.chrome.com/docs/devtools/issues).
- React: [`hydrateRoot`](https://react.dev/reference/react-dom/client/hydrateRoot).
