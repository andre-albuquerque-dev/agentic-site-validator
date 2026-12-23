---
name: framework-runtime-errors
description: Decodes front-end framework messages in a production console - minified React errors, hydration mismatches in React, Next.js, Vue, Nuxt, Angular and Svelte, chunks that fail to load after a deploy, development builds shipped to production, and jQuery load-order and Migrate messages. Use when the site profile names a framework and the console shows its errors or warnings.
license: Proprietary (see LICENSE)
metadata:
  author: agentic-site-validator
  version: "1.0"
---

# Framework runtime errors

Production builds shorten framework errors to codes or bare links and drop most warnings, so a live site's console says little on its own. `console-triage` groups and explains entries of every kind; this skill decodes what the frameworks print. Read only the reference for the framework the profile detected.

| Framework in the profile | Read |
|---|---|
| `react`, `nextjs`, `gatsby` | [React and Next.js](references/react-nextjs.md) |
| `vue`, `nuxt` | [Vue and Nuxt](references/vue-nuxt.md) |
| `angular` | [Angular](references/angular.md) |
| `svelte`, `jquery` | The sections below |

## What production consoles print

| Class | Console signal | Usually means | Severity |
|---|---|---|---|
| Hydration mismatch | React `#418`; Vue "Hydration completed but contains mismatches."; Angular `NG0500` to `NG0502`; Svelte a bare link to `svelte.dev/e/hydration_mismatch` | The server's HTML and the first client render differ, so the framework renders part of the page, or all of it, again | `major` |
| Chunk load failure | `ChunkLoadError`; "Failed to fetch dynamically imported module" in Chromium; "Importing a module script failed." in WebKit | A script split from the main bundle did not load, often because a deploy removed files that a cached page still references | `major`: the feature behind the chunk does not work |
| Development build in production | React's missing `key` warning; any `[Vue warn]`; Angular `NG0100`; Svelte messages in their long form, `[svelte] <code>` and a text | These frameworks print them only from development builds, so a development build is deployed: larger, slower and noisier | `minor`, naming the cost |

## Svelte

- Svelte 5 prints its runtime warnings in production as a bare link, such as `https://svelte.dev/e/hydration_mismatch`; the page at the link explains the code. The development build prints `[svelte] hydration_mismatch`, the message and where it occurred.
- `hydration_mismatch` usually means output that differs between server and client, or invalid HTML that the browser repaired before Svelte read it.

## jQuery

| Console signal | Usually means | Severity |
|---|---|---|
| `$ is not defined` or `jQuery is not defined` in Chromium; `Can't find variable: $` in WebKit | jQuery loaded after a script that uses it, loads with `async` or `defer` while an inline script calls it at once, or failed to load | `major`, as an uncaught exception |
| "JQMIGRATE: Migrate is installed" | jQuery Migrate restores APIs that newer jQuery removed; its production build prints only this line | `info` |
| Other `JQMIGRATE:` warnings, naming deprecated APIs | The development build of jQuery Migrate is deployed, since only that build warns; the warnings list what a jQuery upgrade would break | `minor` |
| "JQMIGRATE: ... REQUIRED" or "Migrate plugin loaded multiple times" | Migrate does not support the jQuery version on the page, or is loaded twice | `minor` |

## Causes of hydration mismatches

Name the likely cause, labeled as likely:

- **Values that differ between server and client:** dates and times, time zones, random numbers, locale formatting.
- **Rendering that branches on the environment** during the first render: `typeof window`, browser-only APIs, the window size.
- **Invalid HTML nesting,** such as a `div` inside a `p` or a link inside a link: the browser repairs the markup before the framework reads it.
- **Scripts that change the page before hydration:** tag managers, A/B testing, personalization and translation widgets. Compare with the third parties on the board.
- **Something between server and browser that rewrites the HTML:** CDN minification or optimization.

Browser extensions also cause mismatches, but only on visitors' machines: the tool's browsers run without extensions.

## Confirm

- A mismatch on both loads is persistent. On one load only, suspect values that change between loads, such as the time or random numbers.
- A chunk failure is confirmed by the failed request for the chunk on the board. A 404 for a hashed file name points to a deploy; a timeout points to the network.

## References

- React: [error #418](https://react.dev/errors/418) and [`hydrateRoot`](https://react.dev/reference/react-dom/client/hydrateRoot).
- Next.js: [Text content does not match server-rendered HTML](https://nextjs.org/docs/messages/react-hydration-error).
- Vue: [hydration mismatch](https://vuejs.org/guide/scaling-up/ssr.html#hydration-mismatch); Nuxt: [Nuxt and hydration](https://nuxt.com/docs/guide/best-practices/hydration).
- Angular: [error encyclopedia](https://angular.dev/errors) and [hydration guide](https://angular.dev/guide/hydration).
- Svelte: [runtime warnings](https://svelte.dev/docs/svelte/runtime-warnings).
- jQuery: [jQuery Migrate](https://github.com/jquery/jquery-migrate).
