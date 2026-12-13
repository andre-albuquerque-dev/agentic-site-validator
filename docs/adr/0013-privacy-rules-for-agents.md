# ADR-0013: Privacy rules every agent follows

- **Status:** Accepted
- **Date:** 2026-12-13
- **Extends:** [ADR-0005](0005-local-first-privacy-and-lgpd.md)

## Context

[ADR-0005](0005-local-first-privacy-and-lgpd.md) made the tool local-first, with redaction and retention limits. Since then, agents gained more autonomy: they type in search fields ([ADR-0011](0011-typing-in-search-fields.md)) and the lead can draft skills ([ADR-0012](0012-lead-managed-skills.md)). The maintainer asked that the restrictions of the LGPD ([Lei nº 13.709/2018](https://www.planalto.gov.br/ccivil_03/_ato2015-2018/2018/lei/l13709.htm)) be explicit for every agent.

Public pages often contain personal data about third parties: names in news and reviews, contact details, comments. The LGPD still applies to that data: Art. 7, §3 requires that the processing of personal data whose access is public consider the purpose, good faith and public interest that justified making it available.

## Decision

### 1. One purpose: the technical quality of the page

Personal data that appears on a page is incidental. Agents never collect it on purpose, never extract it into lists, never build profiles of people, and never run a scenario whose goal is to find personal data (Art. 6, I and III; Art. 7, §3).

### 2. What agents may keep

| Data | What agents keep | What they never keep |
|---|---|---|
| Page text and DOM | Short snippets needed as evidence, after redaction | The full text or HTML of the page, in reports or prompts |
| Form fields | Labels, types, `autocomplete` tokens and attributes | Values, including prefilled ones |
| Cookies and web storage | Names, domains, flags and expiry | Values |
| Requests and responses | Redacted URL, method, status, timing, size and redacted headers | Bodies, except a redacted snippet of up to 300 characters for API errors |
| Screenshots | Local files, with form fields and personal-data fields masked | Copies sent anywhere, unless the user opts into vision review |
| Typed text | The search terms of [ADR-0011](0011-typing-in-search-fields.md), listed in the report | Anything else. Agents never type personal data |

### 3. Consent banners: never accept on anyone's behalf

- An agent never accepts optional cookies. It is not a data subject and cannot consent for anyone, and accepting would also load trackers and change what is measured.
- When the banner offers "reject all" or "necessary only" as a classified UI control, the agent chooses it. Otherwise it hides the banner with CSS for screenshots, without interacting, and records that it did.
- Scrolling or interacting with the page is never treated as consent. The ANPD's guide on cookies says that consent must be free, informed and unambiguous, and that tacit mechanisms, such as assuming consent when the user keeps browsing, are not recommended ([Guia orientativo: Cookies e proteção de dados pessoais](https://www.gov.br/anpd/pt-br/documentos-e-publicacoes/guia-orientativo-cookies-e-protecao-de-dados-pessoais.pdf), October 2022, pages 17 to 19).
- `network.privacy-signals` compares what the banner offers with the guide's good practices: a visible button to reject all non-necessary cookies on the first level (page 30), and consent-based cookies disabled by default (page 31). These are signals for review, not a legal assessment.

### 4. Screenshots are masked

Every screenshot masks inputs, text areas and elements with personal-data `autocomplete` tokens, using the `mask` option of Playwright's screenshot API. Screenshots stay on the machine, are sent to Claude only with the user's opt-in, and can be left out of exports.

### 5. No inferences about people

Agents never infer or label personal characteristics of anyone, such as racial or ethnic origin, religious belief, political opinion, health or sex life, which the LGPD treats as sensitive personal data (Art. 5, II; Art. 11). Findings describe the page, never people.

### 6. More redaction

In addition to the list in [ADR-0005](0005-local-first-privacy-and-lgpd.md), redaction masks:

- URL query parameters whose names suggest personal data, such as `email`, `cpf`, `cnpj`, `phone`, `tel`, `name` and `nome`;
- IPv4 and IPv6 addresses inside response snippets.

Redaction also runs on skills drafted by the lead and on everything sent to Claude.

### 7. Claude means an international transfer

- Claude is off by default. When the user turns it on, the UI states that redacted findings will be sent to Anthropic's API, outside Brazil. Art. 33 of the LGPD governs international transfers of personal data.
- The design aims to send no personal data at all: structured findings after redaction and short snippets. Never cookies, form values, bodies or, without opt-in, screenshots.
- If a user's processing involves personal data anyway, the legal basis for the transfer is the user's decision, as controller.

### 8. Roles

- The person who runs the tool decides what to validate and is the controller of any personal data a run processes (Art. 5, VI).
- The project and its maintainers receive nothing from runs: no telemetry and no remote logs.
- When Claude is on, Anthropic processes the data under the user's own account terms.

### 9. Transparency and records

Every report has a privacy section: the categories of data collected, redactions by type (counts only), what was masked, whether a consent banner was rejected or hidden, the typed search terms, whether Claude was used and how many items were sent, and when the report will be deleted. It serves as the user's record of the processing (Art. 6, VI; Art. 37).

### 10. Enforced in code, restated in prompts

The executor, the redaction module and the storage module enforce these rules. Agent prompts restate them so agents reason within them, and no skill can relax them.

## Consequences

- Some evidence is lost, such as values and response bodies. Accepted, as in ADR-0005.
- Hiding a banner can hide defects in the banner itself, so the banner is reported on its own.
- A golden test seeds synthetic personal data in the fixture site and fails if any of it appears in a report, a prompt or a drafted skill.
- This record describes engineering decisions. It is not legal advice.
