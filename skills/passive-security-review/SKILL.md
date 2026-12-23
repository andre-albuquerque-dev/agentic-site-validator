---
name: passive-security-review
description: Maps what a passive look at a page's responses, certificate, cookies, scripts and visible errors can reveal onto the OWASP Top 10:2025 categories, with the signal, the evidence, the severity and the limit of each, and names the categories a passive run cannot assess. Never sends a payload. Use when reviewing a page's security signals beyond its response headers.
license: Proprietary (see LICENSE)
metadata:
  author: agentic-site-validator
  version: "1.1"
---

# Passive security review

Passive only: read what the page already sent to an ordinary visitor. Never send payloads, fuzz parameters, probe paths, scan ports, replay requests or test credentials ([ADR-0009](../../docs/adr/0009-adaptive-scenario-planning.md), [ADR-0010](../../docs/adr/0010-accept-any-public-website.md)). A passive signal is an **exposure** or a **missing protection**, never a proven vulnerability: write "the page exposes" or "the response lacks", never "the site is vulnerable".

## Signals by OWASP Top 10:2025 category

| Category | Passive signal | Evidence | Default severity |
|---|---|---|---|
| A02 Security Misconfiguration | Missing or weak security headers | The response headers (`security-headers`) | per `security-headers` |
| A02 | Server or framework version disclosed: `Server: nginx/1.18.0`, `X-Powered-By: PHP/7.4.3`, `X-AspNet-Version` | The header and its value | `minor` with a version, `info` with a product name only |
| A02 | A CORS response with `Access-Control-Allow-Origin: *` and `Access-Control-Allow-Credentials: true` | The first-party API response that carries both | `major`: browsers reject the pair, and it shows a misconfigured policy |
| A02 | Source maps served on production for first-party scripts | A `SourceMap` header or `//# sourceMappingURL` that loads | `info`: it eases analysis, it is not a flaw on its own |
| A03 Software Supply Chain Failures | A library version inside a published advisory's affected range: jQuery before 3.5.0 (CVE-2020-11022, CVE-2020-11023); AngularJS 1.x, out of support since 2022-01-01 | The version, read from the library's own global or banner | `major` for a version in a published CVE range, `minor` for an unsupported version with no specific CVE |
| A03, A08 Software or Data Integrity Failures | A third-party script or stylesheet from a CDN without Subresource Integrity (`integrity`) | The tag and its host | `minor`; `info` for scripts whose content changes by design, such as tag managers |
| A04 Cryptographic Failures | The page, or a form's action, served over HTTP; HTTP that does not redirect to HTTPS | The URL and the response | `critical` for a password or payment field on HTTP, `major` otherwise |
| A04 | Mixed content: HTTP subresources on an HTTPS page | The request URL; active content is blocked by the browser | `major` for active content (scripts, iframes), `minor` for images and media |
| A04 | Certificate close to expiry, or a TLS version below 1.2 | The response's security details | `major` under 14 days or below TLS 1.2, `minor` under 30 days |
| A04 | Cookies without `Secure` on HTTPS; session-like cookies without `HttpOnly` | The `Set-Cookie` attributes, values never kept | per `security-headers` |
| A07 Authentication Failures | A login form whose page or action is not HTTPS | The form's action and the page URL | `critical` |
| A10 Mishandling of Exceptional Conditions | A stack trace, SQL error, file path or framework debug page visible in the page or in a response body | The visible text, cut to what identifies the leak | `major` |

## What a passive run cannot assess

- **A01 Broken Access Control, A05 Injection, A06 Insecure Design:** they need authenticated sessions, crafted input or design documents. List them as *not assessed*, never as passed.
- **A09 Security Logging and Alerting Failures:** logs and alerts are not visible from outside.
- A version disclosed by a header can be wrong or patched by a distribution: confidence is `likely` at most, unless the library itself reports its version.

## Evidence bar

A signal becomes a security finding only when the evidence names what it exposes, to whom, and with what outcome: a session cookie that scripts can read, a page that other sites can frame, a library inside a published advisory's range. When a passive look cannot name the outcome, report `info`, with the test the site's team could run.

- **Look for what neutralizes it.** A missing `HttpOnly` matters only on a session-like cookie; a library version counts only when the library itself reports it.
- **Claim only what the evidence shows.** Likelihood, impact and confidence follow the passive evidence. Confirming a flaw takes an active test: name it as the next step for the site's team, never run it.

## Reporting

- Reference the category, such as `{ source: 'OWASP Top 10:2025', clause: 'A04', url: 'https://owasp.org/Top10/2025/' }`, and the CVE or the specification behind the signal.
- One signal, one finding. Group the version disclosures of one server into one finding.
- Never quote a cookie value, a token or a credential: describe the attribute that is missing.

## References

- OWASP, [Top 10:2025](https://owasp.org/Top10/2025/), including [A07 Authentication Failures](https://owasp.org/Top10/2025/A07_2025-Authentication_Failures/) and [A10 Mishandling of Exceptional Conditions](https://owasp.org/Top10/2025/A10_2025-Mishandling_of_Exceptional_Conditions/).
- OWASP, [Application Security Verification Standard 5.0.0](https://owasp.org/www-project-application-security-verification-standard/), May 2025: the detailed requirements behind each signal.
- NVD, [CVE-2020-11022](https://nvd.nist.gov/vuln/detail/CVE-2020-11022) and [CVE-2020-11023](https://nvd.nist.gov/vuln/detail/CVE-2020-11023), jQuery before 3.5.0.
- MDN, [Subresource Integrity](https://developer.mozilla.org/en-US/docs/Web/Security/Subresource_Integrity), [Mixed content](https://developer.mozilla.org/en-US/docs/Web/Security/Mixed_content) and [CORS errors](https://developer.mozilla.org/en-US/docs/Web/HTTP/Guides/CORS/Errors).
- Adapted from the validation phase of [`security-audit`](https://github.com/cloudflare/security-audit-skill/tree/0f8d276b99c3) (Cloudflare, MIT): a candidate becomes a finding only with a concrete affected party and outcome, and its likelihood, impact and confidence stay within the evidence.
