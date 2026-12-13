# ADR-0005: Local-first privacy, aligned with the LGPD

- **Status:** Accepted
- **Date:** 2026-12-13
- **Extended by:** [ADR-0013](0013-privacy-rules-for-agents.md), the privacy rules every agent follows

## Context

A validated page, its network traffic and its console can contain personal data: names, e-mail addresses, CPF numbers, session tokens. Reports are stored and may be shared, and the optional Claude layer sends data to a third party. The project must respect Brazil's General Data Protection Law, the LGPD ([Lei nº 13.709/2018](https://www.planalto.gov.br/ccivil_03/_ato2015-2018/2018/lei/l13709.htm)), and must not put the user's machine or data at risk.

The person who runs the tool decides what to validate and is the one processing the data; the project never receives it. The project's job is to make the safe behavior the default, in line with Art. 46 §2, which requires security measures from the design of a product onward.

## Decision

| LGPD | What the tool does |
|---|---|
| Purpose and necessity (Art. 6, I and III) | Collects only what the checks need. Response bodies, cookie values and web storage contents are not stored. Forms are never filled in or submitted. |
| Security and prevention (Art. 6, VII and VIII; Art. 46) | Redacts data before anything is stored, logged or sent (list below). Each run uses a fresh, isolated browser context and never touches the user's own browser profile, cookies or passwords. |
| Transparency (Art. 6, VI) | The report states what was collected, how many items of each kind were redacted, and whether Claude was used. |
| Deletion when processing ends (Art. 15 and 16) | Reports are deleted after a retention period, and the user can delete them from the UI at any time. |

### Redaction

Applied to findings, evidence, logs and anything sent to Claude:

- e-mail addresses, CPF and CNPJ numbers, and phone numbers;
- payment card numbers, confirmed with the Luhn checksum to limit false positives;
- JSON Web Tokens and API keys with well-known formats;
- the `Authorization`, `Cookie` and `Set-Cookie` headers;
- URL query parameters with credential-like names, such as `token`, `key`, `secret`, `password`, `session`, `code` and `signature`.

Redaction prefers false positives: when in doubt, a value is masked. Its unit tests use synthetic data only.

### Local storage and retention

- Reports are saved in a local folder ignored by Git, with a retention limit (30 days by default) and a disk quota. The UI can delete one report or all of them.
- There is no telemetry, no analytics and no remote logging.
- Screenshots cannot be reliably redacted. They stay on the machine and are sent to Claude only when the user opts into vision review.

### The optional Claude layer

- Only structured, redacted findings and short evidence snippets are sent, never whole pages, request bodies or cookies.
- The UI shows when Claude is on, and the report records it along with token usage.
- Data sent to the API is governed by the user's own Anthropic account terms.

## Consequences

- Some debugging context is lost, such as full response bodies. Short sanitized snippets cover most diagnoses.
- Over-redaction can mask harmless values, such as a number that looks like a CPF. That cost is accepted.
- Every new evidence type must go through redaction before it can be stored, which reviewers check in pull requests.
- This record describes engineering decisions. It is not legal advice.
