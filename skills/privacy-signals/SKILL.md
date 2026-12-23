---
name: privacy-signals
description: Records the privacy signals visible on the network before and after a consent choice - cookies by name and flags, third-party domains contacted, and whether the consent banner offers a clear way to reject - and compares them with the ANPD cookie guide's good practices, as signals for review and never as a legal verdict. Use on every run, in the network agent's privacy scenario.
license: Proprietary (see LICENSE)
metadata:
  author: agentic-site-validator
  version: "1.0"
---

# Privacy signals

These are signals for a person to review, not a legal assessment. Never write that a site "violates the LGPD"; write what was observed and which good practice of the ANPD's guide it differs from.

## Before any consent choice

- Cookies set: name, domain, first or third party, flags and expiry. Never values.
- Third-party domains contacted.
- Classify a cookie's purpose only when its domain or name makes it self-evident, such as a known analytics or advertising service, and label the classification as an inference.

## The banner's first level

Compare with the ANPD guide ([Guia orientativo: Cookies e proteção de dados pessoais](https://www.gov.br/anpd/pt-br/documentos-e-publicacoes/guia-orientativo-cookies-e-protecao-de-dados-pessoais.pdf), October 2022):

- Is there a button to reject all non-necessary cookies, easy to see on the first level (page 30)?
- Are consent-based cookies off by default, meaning no non-necessary cookie is set before a choice (page 31)?
- Things the guide says to avoid (page 33): non-necessary cookies enabled by default, and rejection made impossible or hard.

The banner's second level, its preferences panel, is not opened in this passive scenario.

## After a rejection

When the agent rejected cookies through the banner, as `privacy-guard` requires, compare cookies and third-party requests before and after. New non-necessary cookies after a rejection are the strongest signal.

## Severity

| Signal | Severity |
|---|---|
| Non-necessary cookies set after the visitor rejected them | `major` |
| Third-party tracking cookies before any choice; no reject option on the first level | `minor` |
| Counts of cookies and third parties | `info` |

## Write it neutrally

> "Twelve cookies from five third-party domains were set before any consent choice (evidence: cookie names and domains). The banner's first level offers no reject option; the ANPD guide recommends one (page 30)."

## Limits to state

- A cookie's purpose cannot be known for sure from outside.
- Banners and trackers can depend on the visitor's location, and the tool sees the page from one location.

## References

- [ANPD, Guia orientativo: Cookies e proteção de dados pessoais](https://www.gov.br/anpd/pt-br/documentos-e-publicacoes/guia-orientativo-cookies-e-protecao-de-dados-pessoais.pdf), pages 17 to 19, 30, 31 and 33.
- [LGPD, Lei nº 13.709/2018](https://www.planalto.gov.br/ccivil_03/_ato2015-2018/2018/lei/l13709.htm).
- MDN: [Using HTTP cookies](https://developer.mozilla.org/en-US/docs/Web/HTTP/Cookies).
