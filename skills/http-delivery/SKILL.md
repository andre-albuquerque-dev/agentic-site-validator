---
name: http-delivery
description: Judges how a page is delivered over HTTP - cache policies under RFC 9111 (Cache-Control, validators, Vary, Age and CDN cache status), compression, redirect status codes and hops, the protocol in use, CDN and WAF fingerprints, problem details and GraphQL over HTTP status rules. Use when explaining repeat downloads, cache headers, redirects, a CDN in front of the site, or a request an edge blocked.
license: Proprietary (see LICENSE)
metadata:
  author: agentic-site-validator
  version: "1.0"
---

# HTTP delivery

`network-triage` finds what failed; this skill judges how everything else arrives: whether a repeat visit downloads it again, whether it travels compressed, how many hops it takes and who served it. Quote header names and values; never cookie values.

## Cache policy

A content-hashed file name carries a segment that bundlers emit: 8 or more letters and digits, with at least one of each, such as `app.3f9a1c7e.js` or `index-B9Ok3Ar4.js`. A plain word such as `bootstrap` or `MainMenu` is not a hash; a hash without digits is missed, which costs less than a false finding. The thresholds below are the tool's, labeled as such in each result.

| Response | Good policy | Report |
|---|---|---|
| A content-hashed file | `Cache-Control: max-age=31536000, immutable` | Missing, `no-store`, `no-cache` or `max-age` under one day: `minor`, with the bytes a repeat visit downloads again. One day to a year: `info`, since MDN pairs a year with `immutable` for versioned files |
| The HTML document | `no-cache`, meaning store but revalidate every time, or a short `max-age`, with an `ETag` or `Last-Modified` | `max-age` of an hour or more: `review`. Browsers keep it after a deploy, and old HTML can point to chunks the deploy removed; CDN copies (`s-maxage`) can be purged, browser copies cannot |
| A response that sets a cookie | `private` or `no-store` | `Set-Cookie` with `public` or `s-maxage`: `review`. As RFC 9111 notes, `Set-Cookie` does not stop a shared cache from storing the response and serving it to other visitors |
| No `Cache-Control` and no `Expires` | An explicit policy | `info`: caches may still reuse it for a heuristic time, typically 10% of the time since `Last-Modified` |

**Validators:** an `ETag` or `Last-Modified` lets a cache revalidate with a `304` instead of downloading again. A `304` is a success.

**`Vary`:** a compressed response that a shared cache may store needs `Vary: Accept-Encoding`. `Vary: *` stops all reuse, and `Vary: User-Agent` or `Vary: Cookie` on a static file splits the cache per visitor: `info`.

**Was it a cache hit?** The standard header is `Cache-Status` (RFC 9211); CDNs also have their own, in the [CDN reference](references/cdn-fingerprints.md). `Age` usually means a shared cache served the response, but it is not proof: Cloudflare passes an origin's `Age` through on responses it did not cache. Compare the two loads: a miss on the first and a hit on the second explains a faster second time to first byte. An HTML document that the CDN never caches, such as Cloudflare's `DYNAMIC`, makes every visitor wait for the origin: `info`, with the measured time to first byte.

## Compression

- `br`, `zstd` and `gzip` all pass. Brotli and Zstandard are usually smaller than gzip on large text: an `info` note at most.
- JPEG, PNG, WebP, AVIF, WOFF2, MP4 and ZIP are compressed formats already. A `Content-Encoding` on them spends CPU for nothing: `info`.
- The transferred size against the decoded size shows what compression saved.

## Redirects

| Status | Meaning (RFC 9110) | Method on the next request |
|---|---|---|
| `301`, `308` | Permanent: browsers and search engines remember the new URL | `301` may turn `POST` into `GET`; `308` keeps the method |
| `302`, `307` | Temporary: asked again on every visit | `302` may turn `POST` into `GET`; `307` keeps it |
| `303` | See other: fetch another URL with `GET`, as after a form | Always `GET` |

- HTTP to HTTPS should be one permanent hop. A temporary one makes every visit pay the hop again: `info`.
- Each hop costs a round trip, plus a new connection and TLS handshake when the host changes. `network-triage` sets when a chain is too long.
- Chromium upgrades a host on its HSTS list, including the built-in preload list, with a `307` it makes itself, marked `Non-Authoritative-Reason: HSTS`. It costs no round trip and is not a server hop.

## Protocol

- `nextHopProtocol` gives the protocol of each request: `http/1.1`, `h2` or `h3`.
- Runs reach sites through the egress proxy ([ADR-0016](../../docs/adr/0016-address-pinning-egress-proxy.md)), which carries TCP tunnels only, so no run uses HTTP/3. Read HTTP/3 support from the `alt-svc` header, such as `h3=":443"`, and never report HTTP/3 as missing because the run did not use it.

## CDNs and edge blocks

When a response carries a CDN's headers, or a `403`, `429` or `503` needs explaining, read the [CDN reference](references/cdn-fingerprints.md). A status generated by the CDN or its firewall is the edge refusing the tool, not the site failing: report it as blocked, at most `likely`, naming the provider.

## API error bodies

- **Problem details** (RFC 9457): an `application/problem+json` body names the error in `type`, `title` and `status`. Explain the error with those; `detail` and `instance` can carry personal data, so quote them only redacted, within the snippet limit.
- **GraphQL over HTTP:** under its draft specification, a response of type `application/graphql-response+json` with no `data` must carry a `4xx` or `5xx`; with `data` and `errors` it is a partial success with a `2xx`. Many servers answer `application/json` with `200` whatever happened, so the `errors` array decides, as in `network-triage`.

## Statuses that are not failures

`101` (a WebSocket upgrade), `103` (early hints, before the final response), `204` (no content, as beacons receive), `206` (part of a file, as media players request) and `304` (a successful revalidation).

## References

- [RFC 9111, HTTP Caching](https://www.rfc-editor.org/rfc/rfc9111), [RFC 8246, immutable responses](https://www.rfc-editor.org/rfc/rfc8246) and [RFC 9211, Cache-Status](https://www.rfc-editor.org/rfc/rfc9211).
- [RFC 9110, HTTP Semantics: redirection](https://www.rfc-editor.org/rfc/rfc9110#section-15.4) and [RFC 9457, Problem Details](https://www.rfc-editor.org/rfc/rfc9457).
- [GraphQL over HTTP, draft](https://graphql.github.io/graphql-over-http/draft/).
- MDN: [HTTP caching](https://developer.mozilla.org/en-US/docs/Web/HTTP/Caching) and [`nextHopProtocol`](https://developer.mozilla.org/en-US/docs/Web/API/PerformanceResourceTiming/nextHopProtocol).
