---
name: nextjs-signals
description: Next.js specifics in requests and performance data - __NEXT_DATA__ weight in the Pages Router, the App Router's RSC requests, next/image requests and their widths, lazy loading and preload of the LCP image, the x-nextjs-cache header, x-powered-by, and version skew between deploys. Use when reconnaissance detects Next.js and its requests, payloads or images need explaining.
license: Proprietary (see LICENSE)
metadata:
  author: agentic-site-validator
  version: "1.0"
---

# Next.js signals

Read what Next.js leaves in the page and its requests. Never request a Next.js route or endpoint that the page did not request itself.

## Page data

| Router | Signal | Judge |
|---|---|---|
| Pages Router | `script#__NEXT_DATA__`: the page's props as JSON, which the client parses before hydrating | Over 128 kB, the size at which Next.js itself warns: `minor`, with the size. Usually data the page never shows |
| App Router | `self.__next_f` scripts in the HTML; requests with an `_rsc` query and an `rsc` header, answered as `text/x-component` | Prefetches for visible links are normal. A failing `_rsc` request breaks a navigation; weigh a large payload like any script |

## Images

- `next/image` requests go through `/_next/image?url=...&w=<width>&q=<quality>`. When `w` is far above the rendered width times the pixel ratio, the image is oversized, as `responsive-audit` judges it. The usual cause is a missing `sizes`: without it, the browser assumes the image is as wide as the viewport (`css-rendering-failures`).
- `next/image` loads lazily by default, so a hero image is lazy unless the code says otherwise. For a lazy LCP image, which `performance-diagnosis` rates, the Next.js fix is `preload` or `loading="eager"`, with `fetchPriority="high"`; Next.js 16 deprecated the `priority` prop that did this before.

## Headers

| Header | Means | Report |
|---|---|---|
| `x-nextjs-cache`: `HIT`, `STALE`, `MISS` or `REVALIDATED` | Whether a self-hosted Next.js server answered from its own cache | `MISS` on both loads for a page that could be static: `info`, with the time to first byte |
| `x-powered-by: Next.js` | A software disclosure, as `security-headers` treats them | Fixed with `poweredByHeader: false` |

## Version skew

Chunks that fail after a deploy (`framework-runtime-errors`) mean a page from one build asked for files of another. Next.js's `deploymentId` setting, or the host's skew protection, keeps each visitor on one build: recommend it with the chunk finding.

## References

- Next.js: [Large Page Data](https://nextjs.org/docs/messages/large-page-data), [Image component](https://nextjs.org/docs/app/api-reference/components/image), [incremental static regeneration](https://nextjs.org/docs/app/guides/incremental-static-regeneration), [`poweredByHeader`](https://nextjs.org/docs/app/api-reference/config/next-config-js/poweredByHeader) and [`deploymentId`](https://nextjs.org/docs/app/api-reference/config/next-config-js/deploymentId).
