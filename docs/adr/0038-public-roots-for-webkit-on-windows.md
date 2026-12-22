# ADR-0038: On Windows, the tool has the system install the public certificate roots that WebKit needs

- **Status:** Accepted
- **Date:** 2026-12-22
- **Builds on:** [ADR-0010](0010-accept-any-public-website.md) (any public website), [ADR-0016](0016-address-pinning-egress-proxy.md) (TLS ends in the browser)

## Context

On Windows 11, a run on `https://example.com/` lost its three Apple devices: WebKit refused the page with "SSL peer certificate or SSH remote key was not OK", and 38 checks were inconclusive. Chromium, Node.js and OpenSSL accepted the same certificate, and Playwright's WebKit failed on it without this tool too.

Playwright's WebKit for Windows checks certificates against the Windows root store. Windows trusts more authorities than that store holds: it installs each of the others the first time a native program validates a certificate that needs it. WebKit never triggers that. The machine lacked 95 of the 118 public roots Node.js bundles, the one behind `example.com` among them. Once Windows had evaluated that root, it installed it and WebKit loaded the page.

## Decision

- The first time a process launches WebKit on Windows, it asks Windows to evaluate each public root that Node.js bundles (Mozilla's list) and the store lacks. It does so through .NET's `X509Chain`, in one PowerShell process.
- **Windows decides.** It installs the roots in Microsoft's root program, from Microsoft's servers, and ignores the others. The tool never writes to the store, and WebKit's own verification stays on.
- It never fails a run. After 30 seconds, or on any error, WebKit starts with the roots installed so far.
- Other systems are left alone.

## Alternatives considered

- **Give WebKit a list of roots.** This build ignored `CURL_CA_BUNDLE_PATH`, `CURL_CA_BUNDLE` and `SSL_CERT_FILE`, all tested.
- **Ignore certificate errors in WebKit** and verify in the proxy. The certificate checked and the one used would come from different connections. Rejected.
- **Install only the root of a host that failed.** It changes less on the machine, but needs an extra connection to the site, a retry, and the same for every third party on the page. The maintainer chose to ask for all of them.

## Consequences

- The roots stay in the machine's store after the run. They are authorities Windows already trusts and would install when first needed. On the machine above, 80 were installed.
- Measured there, the first launch took 2 seconds for this and later ones 0.4, in parallel with WebKit's launch.
- Where Windows cannot reach Microsoft's servers, or a policy turns off automatic root updates, WebKit still refuses those sites and their checks are inconclusive.
