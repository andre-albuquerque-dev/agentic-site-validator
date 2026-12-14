# ADR-0010: Accept any public website

- **Status:** Accepted, public address check extended by [ADR-0016](0016-address-pinning-egress-proxy.md), navigation timeout raised on a retry by [ADR-0017](0017-capacity-escalation-after-limit-failures.md)
- **Date:** 2026-12-13

## Context

The tool must validate any publicly reachable website: any stack, any language, including slow, heavy, broken or protected sites. It runs on the user's machine, so it must not become a way into the user's private network, and it must respect the protections that sites put in place.

## Decision

### Input

- The user can paste a full URL or just a domain. Input is trimmed and parsed with the [WHATWG URL Standard](https://url.spec.whatwg.org/), which also converts internationalized domain names.
- Only `http` and `https` are accepted. Without a scheme, `https://` is tried first; if the HTTPS connection fails, `http://` is tried once and the missing HTTPS is reported as a finding.
- URLs with embedded credentials (`user:password@host`) are refused, so credentials are never stored or logged.

### Public addresses only

- The hostname is resolved, and every address must be globally reachable according to the IANA special-purpose address registries ([RFC 6890](https://www.rfc-editor.org/rfc/rfc6890)). Loopback, private, link-local, carrier-grade NAT, unique-local IPv6, multicast, documentation and reserved ranges are refused, including IPv4 addresses embedded in IPv6.
- The check repeats on every redirect, up to 10 redirects.
- A user can allow local targets explicitly, to test their own development server.

### Whatever the site returns is analyzed, not refused

- An HTTP error on the main document (such as 404 or 500) is a critical finding, and the rendered page is still validated.
- An invalid TLS certificate is a critical finding. The run stops there unless the user chooses to continue, which the report records.
- A response that is not HTML (a PDF, an image, JSON) is reported with its content type, status, size and caching. Page-level checks are marked not applicable.
- On slow or heavy pages, agents return partial results with reasons when their budgets run out, instead of failing the run.

### Protections are respected, never evaded

- Bot challenges, CAPTCHAs, web application firewalls, geographic blocks, login walls and paywalls are detected and reported as **blocked**. The affected areas become `inconclusive`.
- The tool never solves CAPTCHAs, spoofs browser fingerprints or uses stealth techniques. Its user agent always names the tool.
- `robots.txt` is shown as information. A run is one page requested by a person, like a browser visit, not a crawl.

### Limits that protect the user's machine

A navigation timeout (30 seconds by default) and caps on the elements analyzed, the requests recorded, the screenshot height and the size of response snippets. Hitting a cap is recorded in the coverage of the affected agent.

### Any language, with stated gaps

- Visible error text is matched in English, Portuguese and Spanish. With Claude enabled, other languages are interpreted by the model.
- Cross-origin iframes and closed shadow roots cannot be inspected. The report says so instead of reporting them as clean.

## Consequences

- The tool works on sites it has never seen, and degrades gracefully instead of failing.
- Testing `localhost` requires an explicit opt-in.
- Checking an address and then loading it cannot fully exclude DNS rebinding in between. [ADR-0016](0016-address-pinning-egress-proxy.md) closes that gap for browser traffic: an egress proxy checks every connection and connects to the address it checked.
- Some public sites will be reported as blocked. That is correct behavior, not a defect of the tool.
