# CDN and edge fingerprints

Name the provider in a finding only when its headers say so. None of these headers carries personal data.

| Provider | Identified by | Cache status |
|---|---|---|
| Cloudflare | `server: cloudflare`, `cf-ray` | `cf-cache-status`: `HIT`, `MISS`, `EXPIRED`, `STALE`, `BYPASS`, `REVALIDATED`, `UPDATING`, or `DYNAMIC` for a response not eligible for caching |
| Amazon CloudFront | `x-amz-cf-id`, a `via` ending in `.cloudfront.net (CloudFront)` | `x-cache`: the result type and `from cloudfront`, such as `Hit from cloudfront`, `RefreshHit from cloudfront` (expired, then revalidated) or `Miss from cloudfront` |
| Fastly | `x-served-by` naming `cache-` nodes | `x-cache`: `HIT` or `MISS`, one value per Fastly node the request crossed |
| Akamai | `server: AkamaiGHost` | Not exposed by default |
| Vercel | `server: Vercel`, `x-vercel-id` | `x-vercel-cache`: `HIT`, `MISS`, `STALE`, `PRERENDER`, `REVALIDATED`, `BYPASS` |
| Netlify | A `cache-status` naming `Netlify Edge` | `cache-status` (RFC 9211) |
| Azure Front Door | `x-azure-ref` | `x-cache` |
| Google Cloud load balancing | `via: 1.1 google` | `Age` on cached responses |

## Edge blocks

| Signal | Means |
|---|---|
| `cf-mitigated: challenge` | Cloudflare served a challenge instead of the response: an obstacle, as reconnaissance reports it |
| A `403` with `server: AkamaiGHost` | Akamai, or its firewall, refused the request |
| A `403` with `x-cache: Error from cloudfront` | CloudFront, or its firewall, refused the request |
| A `429`, or a `503` with `Retry-After` | A rate limit, or an origin asking for time: follow the politeness rules of [ADR-0018](../../../docs/adr/0018-capture-once-analyze-many.md), never retry sooner |

An edge block on a subresource may also hit real visitors, but a run cannot tell: report it as blocked for the tool, name the provider, and keep the visitor impact `possible`.

## Sources

- Cloudflare: [cache responses](https://developers.cloudflare.com/cache/concepts/cache-responses/) and [detecting a challenge response](https://developers.cloudflare.com/cloudflare-challenges/challenge-types/challenge-pages/detect-response/).
- Amazon CloudFront: [result types in the standard logs](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/standard-logs-reference.html).
- Fastly: [checking the cache](https://www.fastly.com/documentation/guides/full-site-delivery/caching/checking-cache/).
- Vercel: [response headers](https://vercel.com/docs/headers/response-headers). Netlify: [caching](https://docs.netlify.com/platform/caching/).
- Azure: [Front Door HTTP headers](https://learn.microsoft.com/en-us/azure/frontdoor/front-door-http-headers-protocol). Google Cloud: [external Application Load Balancer](https://cloud.google.com/load-balancing/docs/https).
- The open-source WAF detector wafw00f, whose [plugins](https://github.com/EnableSecurity/wafw00f/tree/master/wafw00f/plugins) match the Cloudflare, CloudFront and Akamai headers above.
