# Privacy and the LGPD

Agentic Site Validator runs on your machine and validates public web pages. Those pages can contain personal data about other people, so the tool is built to collect as little as possible, keep it on your machine and delete it on schedule. This page states every restriction in one place. The decisions behind it are [ADR-0005](adr/0005-local-first-privacy-and-lgpd.md) and [ADR-0013](adr/0013-privacy-rules-for-agents.md).

This page describes how the software behaves. It is not legal advice.

## What the tool never does

- Never sends run data to the project or its maintainers: there is no telemetry, analytics or remote logging.
- Never types personal data. Agents type only a neutral search term into fields classified as search ([ADR-0011](adr/0011-typing-in-search-fields.md)).
- Never submits forms, logs in, buys, deletes or subscribes, and never leaves the page being validated.
- Never reads the values of form fields, cookies or web storage.
- Never stores request or response bodies, except a redacted snippet of up to 300 characters for API errors.
- Never accepts optional cookies or consents on anyone's behalf.
- Never infers or labels personal characteristics of anyone, such as health, religion or political opinion.
- Never collects personal data on purpose, extracts it into lists or builds profiles of people.
- Never uses your own browser profile, cookies or saved passwords. Each run uses a fresh, isolated browser context that is discarded at the end.
- Never sends anything to Claude unless you turn Claude on, and never sends screenshots to Claude.

## What a run keeps

| Data | What is kept | Where |
|---|---|---|
| Findings and evidence | Selectors, short text snippets and request details, after redaction | Your local report folder |
| Cookies and web storage | Names, domains, flags and expiry, never values | Your local report folder |
| API responses | What the body showed (JSON that does not parse, a count of GraphQL errors) and, for a failed call only, its first 300 characters after redaction; never the body | Your local report folder |
| Screenshots | Nothing. Masked images are analysed in memory during the run and discarded when it ends | Never stored |
| Search terms | The terms the agents typed and why the field counted as search | Your local report folder |
| Event log | Every step, message and timing of the run, after redaction | Your local report folder |

Redaction masks e-mail addresses, CPF and CNPJ numbers, phone numbers, payment card numbers, JSON Web Tokens, API keys, credential headers, URL parameters with credential-like or personal-data names, and IP addresses inside response snippets. When in doubt, it masks.

## Retention and deletion

- Reports are deleted after 30 days by default, and the oldest first when the folder passes 500 MB. `ASV_RETENTION_DAYS`, `ASV_QUOTA_MB` and `ASV_DATA_DIR` change them ([ADR-0034](adr/0034-local-server-api.md)).
- You can delete one report or all of them from the UI at any time.
- The report folder is ignored by Git, so reports are not committed by accident.

## Claude is optional

Claude is off by default, and the tool runs every check without it. It takes a server started with `ASV_CLAUDE=1` and a checkbox on each run ([ADR-0040](adr/0040-low-coverage-grade-and-claude-in-the-server.md)). If you turn it on:

- redacted, structured findings and short snippets are sent to Anthropic's API, outside Brazil, which is an international transfer under Art. 33 of the LGPD when personal data is involved;
- the design aims to send no personal data at all, and never sends cookies, form values or response bodies;
- data sent to the API is governed by your own Anthropic account terms;
- the report records that Claude was on, and the tokens and cost of each agent's calls.

## Consent banners

Agents choose "reject all" or "necessary only" when the banner offers it. Otherwise they hide the banner for screenshots without interacting with it. Scrolling or using the page never counts as consent. The `network.privacy-signals` scenario reports what the banner offers and which cookies and third parties were present before any choice, compared with the ANPD's good practices for cookie banners. Those are signals for your review, not a legal assessment.

## Your role

You decide which pages to validate, so you are the controller of any personal data a run processes (LGPD, Art. 5, VI). In practice:

- validate pages for a legitimate purpose, such as the quality of a site you build, test or evaluate;
- do not use the tool to collect information about people;
- if you turn Claude on and your pages contain personal data, decide the legal basis for that transfer;
- share reports with care: they are designed to be safe, but they describe someone's website.

## Every report includes a privacy section

The section lists the categories of data collected, how many items of each kind were redacted, what was masked, what happened to the consent banner, the typed search terms, whether Claude was on, and when the report will be deleted.

## References

- [Lei nº 13.709/2018 (LGPD)](https://www.planalto.gov.br/ccivil_03/_ato2015-2018/2018/lei/l13709.htm): Art. 5 (definitions, including sensitive personal data and controller), Art. 6 (principles: purpose, necessity, transparency, security, prevention and accountability), Art. 7, §3 (personal data whose access is public), Art. 11 (sensitive personal data), Art. 33 (international transfer), Art. 37 (records of processing) and Art. 46 (security measures).
- [ANPD, Guia orientativo: Cookies e proteção de dados pessoais](https://www.gov.br/anpd/pt-br/documentos-e-publicacoes/guia-orientativo-cookies-e-protecao-de-dados-pessoais.pdf), October 2022.

## Reporting a privacy problem

If you find a way the tool collects or exposes more than this page says, report it privately as described in the [security policy](../SECURITY.md).
