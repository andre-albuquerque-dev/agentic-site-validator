# Vue and Nuxt in a production console

## Hydration

- Production Vue logs one error, "Hydration completed but contains mismatches.", with no location. The details appear only in development builds, or when the site's build sets the `__VUE_PROD_HYDRATION_MISMATCH_DETAILS__` flag (Vue 3.4 and later). Report the mismatch, say that production builds hide where it is, and recommend reproducing it in a development build.
- Nuxt's hydration guide names the usual causes: browser-only APIs used during server rendering, data that differs between server and client such as `Math.random()`, rendering based on client-only state such as the window width, third-party libraries that change the DOM (common with tag managers, the guide says), and content based on the current time.

## Development builds

Vue's production builds contain no `[Vue warn]` messages. Any `[Vue warn]` in a live site's console means a development build is deployed: `minor`, with the extra weight and the slower runtime as the impact.

## Chunks

Nuxt and Vue projects built with Vite split code into modules loaded on demand. "Failed to fetch dynamically imported module" in Chromium, or "Importing a module script failed." in WebKit, means one did not load; a 404 for its hashed file name points to a deploy that removed it.

## Sources

- [Vue: Server-Side Rendering, hydration mismatch](https://vuejs.org/guide/scaling-up/ssr.html#hydration-mismatch).
- [Nuxt: Nuxt and hydration](https://nuxt.com/docs/guide/best-practices/hydration).
