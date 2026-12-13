# Security Policy

## Supported versions

Until version 1.0.0, only the latest commit on `main` receives security fixes. After 1.0.0, the latest minor release is supported.

## Reporting a vulnerability

Report vulnerabilities privately through GitHub: open the **Security** tab of this repository and choose **Report a vulnerability**. Do not open a public issue.

Please include the affected version or commit, steps to reproduce and the impact you observed. This is a single-maintainer project: you can expect an acknowledgment within 7 days, and a fix or mitigation plan after triage.

## In scope

- Reaching targets the tool should refuse, such as server-side request forgery to internal networks or escaping the allowed URL schemes.
- Bypassing the ownership verification that gates load testing.
- Escaping the browser sandbox or running code on the host from an analyzed page.
- Personal data or secrets leaking into reports, logs or requests sent to an LLM provider without redaction.
- Vulnerable dependencies with a practical impact on users.

## Out of scope

- Findings that require the attacker to already control the user's machine.
- Behavior of third-party websites analyzed by the tool.

## Good-faith research

Good-faith research is welcome. Only test against systems you own or are authorized to test, and never use this tool to stress or load-test third-party websites.
