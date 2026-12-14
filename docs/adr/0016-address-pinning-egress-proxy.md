# ADR-0016: The browser reaches the network only through an address-pinning egress proxy

- **Status:** Accepted
- **Date:** 2026-12-14
- **Amends:** [ADR-0010](0010-accept-any-public-website.md) (public addresses only)

## Context

[ADR-0010](0010-accept-any-public-website.md) checks that the target resolves to public addresses at intake and on every redirect, and accepts that DNS rebinding between the check and the load cannot be fully excluded. The stage 3 review asked for more: the check must run on every request the browser makes, so a host that resolves to a public address first and a private one later is refused.

Checking inside Playwright's request interception is not enough. The check and the browser would each resolve the name, and a DNS server controlled by an attacker can answer with a public address to the first lookup and a private one to the second, with a time-to-live of zero. The check would pass, and the browser would connect to the private address.

## Decision

### One way out

- Each run starts an **egress proxy** on a free loopback port, and every browser is launched with it as its proxy server.
- The browser sends plain HTTP requests to it in absolute form, and opens HTTPS and WebSocket connections as `CONNECT` tunnels ([RFC 9110, section 9.3.6](https://www.rfc-editor.org/rfc/rfc9110#name-connect)). With a proxy, the browser never resolves host names itself.
- For every request or tunnel, the proxy resolves the host, requires every address to be public with the same check as intake, and **connects only to the addresses it checked**. There is no second lookup for an attacker to answer differently. When a host has IPv6 and IPv4 addresses, the proxy tries them in turn, 250 ms apart, as a browser does without a proxy ([RFC 8305](https://www.rfc-editor.org/rfc/rfc8305)), so a host with a broken IPv6 route still loads.
- The check runs again for every connection, with no cache, so a host that starts resolving to a private address is refused from then on. Refusals are counted per host and reason, and the report shows them. The list keeps 100 entries and the total: a DNS that blocks ads answers `0.0.0.0` for every tracker, and one page can be refused thousands of times.
- Loopback goes through the proxy too. Playwright 1.66 launches Chromium and WebKit without a loopback bypass, which was verified for `127.0.0.1` and `localhost`. A public page therefore cannot reach services on the user's machine, unless the user allowed local targets.

### What stays in the browser

The proxy sees only the host and port inside a `CONNECT` tunnel. Request interception in the browser stays for what only the browser knows: the method, the frame, and whether a request is a navigation. The network and navigation guards ([ADR-0009](0009-adaptive-scenario-planning.md), [ADR-0011](0011-typing-in-search-fields.md)) live there.

TLS ends in the browser. The proxy never decrypts traffic, never sees HTTPS paths, headers or bodies, and keeps no content.

## Alternatives considered

- **Check the address in request interception only.** Simple, but the check and the browser resolve the name separately, so rebinding stays possible. Rejected.
- **Chromium's `--host-resolver-rules`, mapping each host to its checked address.** Set once at launch, so it cannot cover hosts discovered while the page loads, and it does not exist in WebKit. Rejected.
- **Pin the first answer for each host for the whole run.** It also stops rebinding, but silently. Checking every connection makes the attempt visible in the report. Rejected.
- **An existing egress proxy,** such as Stripe's [Smokescreen](https://github.com/stripe/smokescreen) (MIT, about 1,400 stars), which resolves each name and requires a publicly routable address. It is the same pattern for server egress. Rejected as a dependency: it is a separate Go binary for a Node.js tool, while the part needed here is about 150 lines on Node's `http` and `net` modules and reuses the intake check.

## Consequences

- DNS rebinding is closed for browser traffic. Every later component that opens connections to the target must go through the same proxy, including Lighthouse in stage 8.
- Each connection adds one local hop and one lookup. Browsers do not use HTTP/3 through an HTTP proxy, so performance measurements use HTTP/2 or HTTP/1.1. Stage 8 states this next to its numbers.
- The proxy listens on loopback only while a run lasts. Another local process could use it during that time, but it reaches only public addresses, which that process could reach directly anyway.
- Request interception, kept for the guards, starts when the initial load ends. The guards allow everything in the load, and interception would cost every request a round trip to the tool (about 6% of a 150-request load, measured) and disable the browser's HTTP cache ([Playwright: `page.route`](https://playwright.dev/docs/api/class-page#page-route)). The load that the performance agent measures in stage 8 runs without it.
