---
name: brazilian-conformance
description: The Brazilian standards and laws a public website is checked against when it serves Brazil - ABNT NBR 17225:2025 for web accessibility and its two conformance levels over WCAG 2.2, the Brazilian Inclusion Law's article 63 and its accessibility symbol, eMAG on federal government sites, and where the LGPD and consumer-law checks live - each with the signal a run can observe and how to cite it. Use when the page is in Portuguese and serves Brazil, such as a .br domain, a gov.br site or prices in reais.
license: Proprietary (see LICENSE)
metadata:
  author: agentic-site-validator
  version: "1.0"
---

# Brazilian conformance

Applies when the page serves Brazil: a `.br` or `gov.br` domain, prices in reais, or content in Brazilian Portuguese. A page in Portuguese from Portugal is not covered by Brazilian law; say so instead of applying it.

## Web accessibility: ABNT NBR 17225:2025

- **What it is:** *Acessibilidade em conteúdo e aplicações web — Requisitos*, published by ABNT on 2025-03-11, prepared in committee ABNT/CB-040 and developed from **WCAG 2.2**.
- **Two kinds of items:** *requisitos*, the accessible minimum, and *recomendações*, the good practice beyond it.
- **Two conformance levels:** **regular** conformance meets every requirement, in line with WCAG 2.2 level AA. **Full** conformance meets the requirements and the recommendations, with a reasonable justification for any recommendation not met.
- **How to cite:** a check that fails a WCAG 2.2 success criterion cites WCAG 2.2 with its clause. For a Brazilian reader, add "ABNT NBR 17225:2025" as the national norm derived from it. Cite a specific NBR 17225 item only after confirming its number in the norm; never derive an item number from the WCAG clause.
- **Its sibling:** ABNT NBR 17060:2022 covers accessibility of mobile apps, not websites.

## The Brazilian Inclusion Law, article 63

Lei 13.146/2015 (Lei Brasileira de Inclusão) makes accessibility mandatory on websites kept by companies with headquarters or commercial representation in Brazil and by government bodies, following internationally adopted accessibility practices and guidelines. Its paragraph 1 requires **an accessibility symbol in a prominent place**.

| Signal a run can observe | Result |
|---|---|
| WCAG 2.2 A or AA failures on a Brazilian company or government site | Cite the WCAG clause, NBR 17225 and article 63 of Lei 13.146/2015 in the finding's references |
| No accessibility symbol or link to an accessibility page in the header or footer | `info`: a legal requirement to point out, not a measurable defect of the interface |

Name the law as context. The tool does not give legal opinions: write "the law requires", never "the site is illegal".

## Federal government sites: eMAG

The *Modelo de Acessibilidade em Governo Eletrônico* (eMAG), institutionalized by Portaria nº 3 of 2007-05-07, guides federal government sites. Its version 3.1 was built on WCAG 2.0: where it differs from WCAG 2.2 and NBR 17225, the newer rule wins. Signals a run can see on a `gov.br` page:

- an accessibility bar with shortcuts to the content, the menu, the search and the footer;
- a page that explains the site's accessibility features;
- a high-contrast option.

A missing item is `minor`, cited to eMAG. Accessibility failures themselves still cite WCAG 2.2 and NBR 17225.

## Where the other Brazilian checks live

| Topic | Law | Skill |
|---|---|---|
| Cookies, trackers and consent; personal data in the page | LGPD (Lei 13.709/2018) and the ANPD cookie guide | `privacy-signals`, `privacy-guard` |
| Prices, seller identification, withdrawal right in online stores | CDC, Lei 10.962/2004 and Decreto 7.962/2013 | `ecommerce-quality` |
| Language, number, date and currency formats for pt-BR | — | `i18n-quality` |

## References

- ABNT, *ABNT NBR 17225:2025 Acessibilidade em conteúdo e aplicações web — Requisitos*; [copy published by the Câmara dos Deputados](https://www2.camara.leg.br/a-camara/estruturaadm/gestao-na-camara-dos-deputados/responsabilidade-social-e-ambiental/acessibilidade/pdfs/ABNTNBR17225AcessibilidadeDigitalparaWeb.pdf).
- [Lei 13.146/2015](https://www.planalto.gov.br/ccivil_03/_ato2015-2018/2015/lei/l13146.htm), Lei Brasileira de Inclusão da Pessoa com Deficiência, article 63.
- Governo Digital, [accessibility legislation](https://www.gov.br/governodigital/pt-br/legislacao/acessibilidade), including the eMAG and [Portaria nº 3/2007](https://www.gov.br/governodigital/pt-br/legislacao/portaria3_eMAG1.pdf).
- W3C, [WCAG 2.2](https://www.w3.org/TR/WCAG22/), and its [authorized Brazilian Portuguese translation](https://www.w3.org/Translations/WCAG22-pt-BR/).
