---
name: network-triage
description: Classifies failed, slow and heavy requests - DNS, connection, TLS, CORS, HTTP 4xx and 5xx, GraphQL errors inside 200 responses, invalid JSON and redirect chains - groups API calls by endpoint, and separates real failures from cancellations and policy blocks. Use when analyzing the network log of a page.
license: Proprietary (see LICENSE)
metadata:
  author: agentic-site-validator
  version: "1.0"
---

# Network triage

## Classify

| Class | Signal | Usually means |
|---|---|---|
| DNS | `net::ERR_NAME_NOT_RESOLVED` | A domain that does not exist: a typo or a retired vendor |
| Connection | `ERR_CONNECTION_REFUSED`, `ERR_CONNECTION_RESET`, `ERR_TIMED_OUT` | The server is down or refusing |
| TLS | `ERR_CERT_*` | A certificate problem |
| Policy | Blocked by the tool's network or navigation guard | Not a failure: report as blocked by the safety policy |
| CORS | The request fails and the console reports a CORS error | The API's configuration |
| 4xx | 404 missing, 401 or 403 authentication or bot protection, 410 gone, 429 rate limited | A broken reference, an access rule or a limit |
| 5xx | 500 server error, 502, 503 or 504 from a gateway | A server failure |
| GraphQL | A `200` response with an `errors` array | A partial or total failure behind a success status |
| Invalid JSON | A JSON content type whose body does not parse | A broken API or an HTML error page served as JSON |
| Redirects | More than two hops, an HTTP hop, or a loop | Slow, insecure or broken navigation |

## Not failures

- `net::ERR_ABORTED` when the page cancelled the request itself, such as a superseded fetch or a media range request.
- Requests blocked by the safety policy, such as analytics beacons sent with `POST` after the load.
- `401` from optional personalization endpoints when nobody is logged in, unless something visible breaks.
- A missing `favicon.ico`, which is at most `info`.

## APIs

- Group `fetch`, XHR and GraphQL calls by method and normalized path, with IDs replaced by `:id`.
- Per endpoint: count, status distribution, median and maximum latency, size and error rate.
- Report each endpoint once and say whether it fails, is slow, or returns errors in its body.

## Speed and weight

- Main document: time to first byte is good up to 0.8 s and poor above 1.8 s.
- By default, API responses slower than 1 s and resources over 1 MB transferred are flagged. Both limits are configurable.
- Text responses (HTML, CSS, JavaScript, JSON, SVG) over 1 KB without `Content-Encoding` are uncompressed.
- Static files with a content hash in their name should have a long `Cache-Control` max-age.
- Many same-origin requests over HTTP/1.1 are worth an `info` note.

## Confirm and correlate

- Re-observe a failed `GET` on a second load. Never replay a request.
- Publish `network.request.failed`, and link it to the console errors, broken images and slow paints it causes.

## Privacy

Report URLs with query values redacted and headers without credentials. A response body never leaves the tool; an API error keeps at most a redacted 300-character snippet.

## References

- MDN: [HTTP response status codes](https://developer.mozilla.org/en-US/docs/Web/HTTP/Status), [HTTP caching](https://developer.mozilla.org/en-US/docs/Web/HTTP/Caching) and [Compression in HTTP](https://developer.mozilla.org/en-US/docs/Web/HTTP/Compression).
- web.dev: [Time to First Byte](https://web.dev/articles/ttfb).
- GraphQL specification: [Errors](https://spec.graphql.org/October2021/#sec-Errors).
- [RFC 9110, HTTP Semantics](https://www.rfc-editor.org/rfc/rfc9110).
