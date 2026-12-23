---
name: security-headers
description: Compares the main document's response headers with the OWASP Secure Headers Project's recommendations and removal list, and checks the flags of first-party cookies, passively and without sending any payload. Use when reviewing the security headers of an HTML page.
license: Proprietary (see LICENSE)
metadata:
  author: agentic-site-validator
  version: "1.0"
---

# Security headers

Passive only: read the response headers of the main document. Never send payloads, scan ports, enumerate paths or test exploits.

## Recommended headers

The recommended values come from the OWASP Secure Headers Project. They are a strict baseline; a site can be secure with other values, so flag what is missing or clearly weak.

| Header | OWASP recommended value | Flag |
|---|---|---|
| `Strict-Transport-Security` | `max-age=63072000; includeSubDomains` | Missing on an HTTPS page, or `max-age` below one year |
| `Content-Security-Policy` | `default-src 'self'; form-action 'self'; base-uri 'self'; object-src 'none'; frame-ancestors 'none'; upgrade-insecure-requests` | Missing; `script-src` with `'unsafe-inline'` or `'unsafe-eval'` and no nonces or hashes |
| `X-Content-Type-Options` | `nosniff` | Missing |
| `X-Frame-Options` | `deny` | Missing, unless CSP `frame-ancestors` is set |
| `Referrer-Policy` | `no-referrer` | Missing, or `unsafe-url` |
| `Permissions-Policy` | Disables powerful features the page does not use | Missing, as `info` |
| `Cross-Origin-Opener-Policy` | `same-origin` | Missing, as `info` |
| `Cross-Origin-Resource-Policy` | `same-origin` | Missing, as `info` |
| `Cross-Origin-Embedder-Policy` | `require-corp` | Only when the page needs cross-origin isolation |
| `X-Permitted-Cross-Domain-Policies` | `none` | Missing, as `info` |
| `X-DNS-Prefetch-Control` | `off` | `info` only |
| `Cache-Control` | `no-store, max-age=0` | Only for pages that show personal data, which public pages usually do not |
| `Clear-Site-Data` | `"cache","cookies","storage"` | Not applicable: it belongs on logout responses |

## Headers that reveal software

OWASP lists 88 headers to remove because they disclose technology or versions, such as `Server`, `X-Powered-By`, `X-AspNet-Version`, `X-AspNetMvc-Version`, `X-Generator` and `SourceMap`. A version number in them is `minor`; the header without a version is `info`.

## Cookies

For first-party cookies, check the flags, never the values: `Secure` on HTTPS, `SameSite` set, and `HttpOnly` where the cookie looks like a session. Whether a cookie needs JavaScript access cannot be known from outside, so a missing `HttpOnly` is `info`.

## Severity

Headers are defense in depth, so most findings are `minor` or `info`. The exceptions:

- the page is served over HTTP: `major`;
- the page asks for a password over HTTP: `critical`.

## References

- [OWASP Secure Headers Project](https://owasp.org/www-project-secure-headers/), and its [`ci/headers_add.json` and `ci/headers_remove.json`](https://github.com/OWASP/secure-headers-project/tree/3d1eecd0658159f73716afdbf346c86f4214cbcc/ci) (Apache-2.0), updated on 2026-11-23.
- MDN: [Strict-Transport-Security](https://developer.mozilla.org/en-US/docs/Web/HTTP/Headers/Strict-Transport-Security) and [Content-Security-Policy](https://developer.mozilla.org/en-US/docs/Web/HTTP/Headers/Content-Security-Policy).
