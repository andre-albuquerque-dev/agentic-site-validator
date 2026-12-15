# React and Next.js in a production console

## Minified React errors

Production React prints `Minified React error #418; visit https://react.dev/errors/418?args[]=HTML&args[]= for the full message...`. Decode the number at its page before explaining it; never guess from the number. The `args[]` values fill in the full message: for `#418`, `text` or `HTML` says whether text or an element differed.

| Code | Full message, in short | What it means for visitors |
|---|---|---|
| `#418` | Hydration failed because the server rendered text or HTML didn't match the client | React renders that part again on the client, from the nearest Suspense boundary or, without one, the whole root: content can flash, and the server rendering's head start is lost for that part |
| `#422` | An error was thrown while hydrating; React recovered by client rendering from the nearest Suspense boundary | That section renders again on the client; the thrown error is attached as `cause` |
| `#423` | The same, with no Suspense boundary: React client renders the entire root | The whole page renders again on the client: interactivity comes later, and LCP can move later |

React 19 reports these recovered errors through `reportError` by default, so the console shows them as uncaught errors although the page keeps working. Rate them as hydration errors, by their effect, not as crashes.

The full message of `#418` lists the causes React sees most: a `typeof window` branch, values such as `Date.now()` or `Math.random()`, dates formatted in the visitor's locale, external data that changes without a snapshot sent with the HTML, invalid HTML nesting, and browser extensions.

## Next.js

- **Hydration errors** reach a production console as minified React errors. The Next.js page on them adds: nested interactive content such as a link inside a link, browser-only APIs such as `localStorage` during rendering, CSS-in-JS libraries set up incorrectly, and an edge or CDN that modifies the HTML, such as Cloudflare's Auto Minify. On iOS, the system turns phone numbers and e-mail addresses into links and causes mismatches unless the page sets the `format-detection` meta tag, so a real iPhone can mismatch where the tool's browsers do not.
- **Chunks after a deploy:** a `ChunkLoadError`, an error naming a chunk that failed to load, or a failed request for a file under `/_next/static/chunks/` usually means the page's HTML came from a cache that outlived the deploy. Check the document's `Cache-Control` and `Age` headers on the board.
- **Router data:** pages built with the Pages Router embed their props in a `__NEXT_DATA__` script; the App Router streams its payload in `self.__next_f` scripts and fetches `?_rsc=` requests to navigate and prefetch. Many `_rsc` requests are normal; failing ones point to the same deploy skew as chunks. `nextjs-signals` covers their weight.

## Gatsby

Gatsby is React: decode its minified errors the same way. A `ChunkLoadError` after a deploy has the same cause as in Next.js.

## Sources

- React error decoder: [#418](https://react.dev/errors/418), [#422](https://react.dev/errors/422) and [#423](https://react.dev/errors/423).
- [Next.js: Text content does not match server-rendered HTML](https://nextjs.org/docs/messages/react-hydration-error).
- MDN: [`reportError()`](https://developer.mozilla.org/en-US/docs/Web/API/Window/reportError).
