# Roadmap

The tool is built in stages. Each stage ends with one or more pull requests that the maintainer reviews against the acceptance criteria below, and the next stage starts after the merge.

| Stage | Delivers | Status |
|---|---|---|
| 0 | Repository bootstrap and protections | Done |
| 1 | Foundation documents | In review |
| 2 | Tooling and CI | Planned |
| 3 | Engine core | Planned |
| 4 | Browser layer and fixture site | Planned |
| 5 | `console` and `network` agents | Planned |
| 6 | `visual` and `responsive` agents | Planned |
| 7 | `dom` agent | Planned |
| 8 | `performance` agent | Planned |
| 9 | Optional Claude layer and skills | Planned |
| 10 | `judge` agent | Planned |
| 11 | Server, UI and report | Planned |
| 12 | One-command start and v1.0.0 | Planned |

## 0. Repository bootstrap

Public repository with a README, the `protect-main` ruleset, code owners and security features ([ADR-0007](adr/0007-protected-main-and-review-flow.md)).

**Accepted when:** a direct push to `main` is rejected. *Verified on 2026-12-13.*

## 1. Foundation documents

License, community files, [architecture](ARCHITECTURE.md), [agents](AGENTS.md), [skills research](SKILLS.md), [device matrix](DEVICES.md), [decision records](adr/) and this roadmap.

**Accepted when:** the maintainer has reviewed the documents and every internal link resolves.

## 2. Tooling and CI

- npm workspaces skeleton: `packages/engine`, `apps/server`, `apps/web` ([ADR-0003](adr/0003-typescript-playwright-monorepo.md)).
- Strict TypeScript, ESLint, Prettier and Vitest.
- GitHub Actions on every pull request, on Node.js 24 and 26: lint, type check, unit tests, a license check of dependencies and a dependency audit.
- Dependabot version updates.

**Accepted when:** CI passes on the pull request, the ruleset requires its checks, and `npm test` runs locally.

## 3. Engine core

- Zod schemas for briefs, results, findings and the report ([agent contract](ARCHITECTURE.md#agent-contract)).
- Orchestrator skeleton: plan, dispatch in bounded parallel groups, supervise, consolidate.
- Step recorder with timings, retry policy with backoff, jitter and a circuit breaker.
- Safety modules: URL policy, redaction ([ADR-0005](adr/0005-local-first-privacy-and-lgpd.md)) and resource guard.

**Accepted when:** a run with stub agents produces a valid report with per-agent steps and timings, and redaction and URL policy are covered by unit tests with synthetic data.

## 4. Browser layer and fixture site

- Playwright session pool, the eight [device profiles](DEVICES.md), the readiness ladder and consent-banner handling.
- Lead agent reconnaissance: status, redirects, page type, obstacles.
- `fixtures/site`: pages with known defects (broken images, console errors, failing APIs, mobile overflow, elements without stable locators) and one clean page.

**Accepted when:** golden tests can drive any agent against the fixture site, and reconnaissance identifies each fixture's page type and obstacles.

## 5. `console` and `network` agents

**Accepted when:** each finds every seeded defect in its area, reports nothing on the clean page, and marks a defect `confirmed` only after it reproduces on a second load.

## 6. `visual` and `responsive` agents

**Accepted when:** broken images, visible error text, overflow, small touch targets and a zoom-blocking viewport are found on the fixture site across all eight profiles, with screenshots within the size caps.

## 7. `dom` agent

**Accepted when:** every seeded element without a stable locator gets a suggestion, each suggested Playwright locator resolves to exactly one element on the fixture page, and the testability score matches the fixture's expected value.

## 8. `performance` agent

- Lighthouse on mobile and desktop presets, median of three runs, and `web-vitals` in the page.
- Gated load test with ramp, ceilings and safety stop ([ADR-0004](adr/0004-load-testing-only-on-verified-targets.md)).

**Accepted when:** metrics are reported for the fixture site, a load test against an unverified remote target is refused (tested), and the safety stop triggers against a deliberately slow local endpoint.

## 9. Optional Claude layer and skills

- Claude client, typed tools, structured outputs, refusal fallbacks and token accounting ([ADR-0002](adr/0002-deterministic-checks-with-optional-llm.md)).
- Skills loader, vendored skills with `skills/skills-lock.json` checked in CI, and the project-authored skills ([ADR-0006](adr/0006-agent-skills-format-and-vendoring-policy.md)).

**Accepted when:** every test still passes without credentials, the lock check runs in CI, and with credentials the on-demand evaluations meet their thresholds on the fixture site.

## 10. `judge` agent

**Accepted when:** fixture pages get deterministic area scores and grades, `inconclusive` areas are excluded from the grade, and every claim in a Claude-written verdict cites a finding ID that exists in the report.

## 11. Server, UI and report

- Fastify API with Server-Sent Events, bound to `127.0.0.1`.
- React UI: start a run, follow each agent live, read the report (timeline, steps, findings, device gallery, verdict), export JSON and HTML.
- Visual design guided by the `frontend-design` and `web-design-guidelines` skills.

**Accepted when:** end-to-end tests cover starting, following, reading and exporting a run, and the report page passes the tool's own validation.

## 12. One-command start and v1.0.0

- `npm start` on a fresh clone checks the Node.js version, installs dependencies, downloads Chromium and WebKit after saying so, builds, starts the server and opens the browser.
- A Docker alternative based on Playwright's official image.
- README with usage and screenshots, changelog and release `v1.0.0`.

**Accepted when:** CI proves the one-command start on fresh clones on Windows, macOS and Linux, and the release is tagged.
