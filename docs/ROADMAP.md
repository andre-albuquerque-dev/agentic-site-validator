# Roadmap

The tool is built in stages. Each stage ends with one or more pull requests that the maintainer reviews against the acceptance criteria below, and the next stage starts after the merge.

| Stage | Delivers | Status |
|---|---|---|
| 0 | Repository bootstrap and protections | Done |
| 1 | Foundation documents | Done |
| 1b | Agent communication, adaptive scenarios and public websites | Done |
| 1c | Agent configuration, skills, search typing and privacy rules | Done |
| 1d | Model, effort and token budget per role | Done |
| 2 | Tooling and CI | Done |
| 3 | Engine core | Done |
| 4 | Browser layer and fixture site | Done |
| 5 | `console` and `network` agents | Done |
| 6 | `visual` and `responsive` agents | Done |
| 7 | `dom` agent | Done |
| 8 | `performance` agent | Done |
| 9 | Optional Claude layer and skills | Done |
| 10 | `judge` agent | Done |
| 11 | Server, UI and report | Done |
| 12 | One-command start and v1.0.0 | In progress |

## 0. Repository bootstrap

Public repository with a README, the `protect-main` ruleset, code owners and security features ([ADR-0007](adr/0007-protected-main-and-review-flow.md)).

**Accepted when:** a direct push to `main` is rejected. *Verified on 2026-12-13.*

## 1. Foundation documents

License, community files, [architecture](ARCHITECTURE.md), [agents](AGENTS.md), [skills research](SKILLS.md), [device matrix](DEVICES.md), [decision records](adr/) and this roadmap.

**Accepted when:** the maintainer has reviewed the documents and every internal link resolves. *Merged on 2026-12-13.*

## 1b. Agent communication, adaptive scenarios and public websites

Design extension, before any code:

- How agents communicate: the lead as the only coordinator, the evidence board and typed messages ([ADR-0008](adr/0008-orchestrator-and-evidence-board.md)).
- How agents adapt to each site: the site profile, the [scenario catalog](SCENARIOS.md), risk-based planning, follow-ups and the safe action vocabulary ([ADR-0009](adr/0009-adaptive-scenario-planning.md)).
- Which websites the tool accepts: any public website, with the address checks and the limits that come with it ([ADR-0010](adr/0010-accept-any-public-website.md)).
- README, architecture and agent documents updated to match.

**Accepted when:** the maintainer has reviewed the design, every internal link resolves and every diagram renders. *Merged on 2026-12-13.*

## 1c. Agent configuration, skills, search typing and privacy rules

- Agent definitions in `agents/`: shared rules and one prompt per agent, with what each receives, knows and returns.
- 22 project skills in `skills/`, documented in [SKILLS.md](SKILLS.md), with corrections to the stage 1 research.
- Typing in search fields, never submitting ([ADR-0011](adr/0011-typing-in-search-fields.md)); search, SEO, security header and privacy scenarios.
- The lead assigns, adds and drafts skills ([ADR-0012](adr/0012-lead-managed-skills.md)).
- Explicit LGPD rules for every agent ([ADR-0013](adr/0013-privacy-rules-for-agents.md), [PRIVACY.md](PRIVACY.md)).

**Accepted when:** every skill's frontmatter conforms to the Agent Skills specification, every agent definition references only existing skills and scenarios, every internal link resolves, and the maintainer has reviewed the design. *Merged on 2026-12-13.*

## 1d. Model, effort and token budget per role

- Lead on Claude Opus 5.5 at high effort, judge on Sonnet 5.5 at medium, specialists on Haiku 5.5 at low, with a narrow escalation rule ([ADR-0014](adr/0014-model-effort-and-token-budget-per-role.md)).
- Model, effort, maximum output and token budget in each agent's frontmatter; a token economy section in the shared instructions.

**Accepted when:** every agent definition names a known model and effort, every internal link resolves, and the maintainer has reviewed the design. *Merged on 2026-12-13.*

## 2. Tooling and CI

- npm workspaces skeleton: `packages/engine`, `apps/server`, `apps/web` ([ADR-0003](adr/0003-typescript-playwright-monorepo.md)).
- Strict TypeScript, ESLint, Prettier and Vitest.
- GitHub Actions on every pull request, on Node.js 24 and 26: lint, type check, unit tests, a license check of dependencies and a dependency audit.
- Validation of `agents/`, `skills/` and internal links in CI, moved forward from stage 9.
- Dependabot version updates.

**Accepted when:** CI passes on the pull request, the ruleset requires its checks, and `npm test` runs locally.

## 3. Engine core

- Zod schemas for briefs, results, findings and the report ([agent contract](ARCHITECTURE.md#agent-contract)).
- Message schemas, the event bus with its event log, and the evidence board ([ADR-0008](adr/0008-orchestrator-and-evidence-board.md)).
- Orchestrator skeleton: plan, dispatch by concurrency mode within the resource limits ([ADR-0015](adr/0015-agent-scheduling-by-concurrency-mode.md)), answer requests for help, supervise, consolidate findings into incidents.
- Step recorder with timings, retry policy with backoff and jitter.
- URL intake and the public address check ([ADR-0010](adr/0010-accept-any-public-website.md)).
- Safety modules: redaction ([ADR-0005](adr/0005-local-first-privacy-and-lgpd.md)) and resource guard.

**Accepted when:**
- a run with stub agents produces a valid report with per-agent steps and timings, and the report's timeline can be rebuilt from the event log alone;
- a stub agent that asks for help receives a directive, and one that exhausts its budget ends `inconclusive` with the reason;
- unit tests cover URL intake with bare domains, internationalized domain names and URLs with credentials, refused private IPv4 and IPv6 ranges including IPv4 addresses embedded in IPv6, and the check repeated on redirects;
- redaction is covered by unit tests with synthetic data.

## 4. Browser layer and fixture site

- Playwright session pool, the eight [device profiles](DEVICES.md), the readiness ladder and consent-banner handling.
- Lead agent reconnaissance: status, redirects, obstacles, the site profile and the element inventory.
- The scenario catalog, the risk-based planner, the safe action executor with its click classifier, and the network guard ([ADR-0009](adr/0009-adaptive-scenario-planning.md)).
- `fixtures/site`: pages with known defects (broken images, console errors, failing APIs, mobile overflow, elements without stable locators), one clean page, one page per page type (store, article, web app, documentation, landing page, form), and trap elements such as "Buy now", a submit button and "Delete account".

Delivered in six pull requests, each reviewable on its own:

| Part | Delivers |
|---|---|
| 4a | Browser foundation: device profiles, session pool, the address-pinning egress proxy ([ADR-0016](adr/0016-address-pinning-egress-proxy.md)), network and navigation guards with the GraphQL and Algolia rules, readiness ladder, consent banners, masked screenshots, capacity that grows by 30% after a failure caused by a limit ([ADR-0017](adr/0017-capacity-escalation-after-limit-failures.md)), and the fixture site's server with its first pages |
| 4b | Reconnaissance: status, redirects, obstacles, the site profile and the element inventory, with one fixture page per page type |
| 4c | Scenarios: the catalog, the risk-based planner, the click and search classifiers, the safe action executor and the trap pages |
| 4d | Resource-aware admission: the CPU and event-loop gates next to the memory gate, context shares per agent and worker threads for analyzers ([ADR-0020](adr/0020-resource-aware-admission.md)) |
| 4e | Results model: the `Check` and `CheckResult` schemas, the `check.result` event, `Finding.checkId`, fingerprints and `docs/CHECKS.md` ([ADR-0019](adr/0019-check-catalog-and-results-model.md)) |
| 4f | Captures: capture A from reconnaissance, capture B for reproduction, one capture per device, politeness toward the target and obstacles during the run ([ADR-0018](adr/0018-capture-once-analyze-many.md)) |

**Accepted when:**
- golden tests can drive any agent against the fixture site;
- each fixture page type produces its expected site profile and plan, with the reasons recorded;
- trap elements are never clicked, and a `POST` triggered by an interaction is aborted and reported as blocked by the safety policy;
- the search classifier types only into search fields: fields with personal-data `autocomplete` tokens and login forms are never typed into, Enter is never pressed, a scripted navigation is aborted, and the Algolia allow-list passes only its documented read-only endpoints;
- consent banners are rejected or hidden, never accepted, and screenshots mask form fields;
- the public address check also runs on every request the browser makes, not only at intake, so a host that resolves to a public address first and a private one later (DNS rebinding) is still refused;
- a stored capture drives an analyzer in a golden test without a browser, and a run with no interactive scenario and no performance agent loads the target at most ten times, counted at the egress proxy;
- a `429` on a capture makes the run wait for its `Retry-After`, a second one stops new captures, and a bot challenge that appears during the run makes the checks that depend on it `inconclusive`, never findings;
- with injected measurements, new work waits while free memory, the event loop or the CPU is past its threshold, starts when nothing else is running, and stops waiting when the run is cancelled.

From stage 5 on, each agent is written as analyzers over captures plus drivers for its live scenarios ([ADR-0018](adr/0018-capture-once-analyze-many.md)), and delivers its checks in `docs/CHECKS.md`, each with a fixture page that passes it and one that fails it ([ADR-0019](adr/0019-check-catalog-and-results-model.md)).

## 5. `console` and `network` agents

Delivered in three pull requests:

| Part | Delivers |
|---|---|
| 5a | The `console` agent: errors on load, after the safe interactions (capture `I`, replayed as `R`), hydration mismatches and third-party errors, each confirmed on a second load |
| 5b | The `network` agent over the page load: failed and unanswered requests, mixed content, compression, cache policy and time to first byte (`network.core`); HTTPS, security headers and version disclosure (`network.security-headers`); redirect chains (`network.redirects`) |
| 5c | The rest of the `network` agent: API health from response bodies (`network.api-health`), cookies and trackers before consent (`network.privacy-signals`), search requests (`network.search`), requests made while scrolling (`network.lazy-requests`) and the third-party budget (`network.third-party-budget`) |

**Accepted when:** each finds every seeded defect in its area, reports nothing on the clean page, and marks a defect `confirmed` only after it reproduces on a second load. Each runs the scenarios its brief selects and reports the skipped ones with the reason, and `console.interaction-smoke` catches an error that appears only after a click.

## 6. `visual` and `responsive` agents

Delivered in three pull requests:

| Part | Delivers |
|---|---|
| 6a | The `responsive` agent over one capture per device: sideways overflow and its cause on all eight, and the viewport meta tag, zoom, touch targets and text size on the phones and the tablet (`responsive.core`); what fixed and sticky elements cover while a phone scrolls (`responsive.sticky-coverage`). Each defect is one finding naming its devices, confirmed in a fresh live session, and the overflow is scanned to the width where it starts |
| 6b | The `visual` agent over the same captures: broken images, visible error text, rendering failures, overlap and clipping (`visual.core`), price rendering (`visual.price-rendering`) and lazy media (`visual.lazy-media`). Text contrast and text alternatives come with axe-core and the `dom` agent in stage 7 |
| 6c | The interactive scenarios, in live sessions through the safe action executor: carousels, tabs and accordions, dialogs and search for `visual`; mobile navigation and orientation for `responsive` |

**Accepted when:** broken images, visible error text, overflow, small touch targets and a zoom-blocking viewport are found on the fixture site across all eight profiles, with screenshots within the size caps. The carousel, tab and dialog scenarios check every panel they open, and the overflow follow-up finds the width where the seeded overflow starts.

## 7. `dom` agent

Delivered in three pull requests:

| Part | Delivers |
|---|---|
| 7a | The `dom` agent over capture A, confirmed on B: accessible names, unique ids and testable locators with a suggestion for each weak element (`dom.core`), one test ID pattern per list (`dom.repeated-items`), links to missing targets (`dom.in-page-links`), and language, title, heading outline, JSON-LD and search metadata (`dom.seo`) |
| 7b | axe-core 4.14 on captures A and B, WCAG A and AA rules only, the ones other checks judge turned off (`dom.automated-accessibility`); what `search-visibility` reads at no extra request: Open Graph share previews and content that only scripts render. `robots.txt` is not read: it would take a request of its own, and blocking an AI crawler is the owner's choice |
| 7c | Forms read by their markup, never typed into or sent (`dom.forms`: labels, required markup, input purpose); the controls that show only after the safe interactions (`dom.dynamic-content`) and the search field's suggestions (`dom.search`), read during capture I's interactions, which `console` shares: no session or search term of the agent's own |

**Accepted when:** every seeded element without a stable locator gets a suggestion, each suggested Playwright locator resolves to exactly one element on the fixture page, and the testability score matches the fixture's expected value. Forms are audited without typing or submitting, and repeated items get one test ID pattern.

## 8. `performance` agent

- Lighthouse on mobile and desktop presets, median of one to three runs ([ADR-0025](adr/0025-adaptive-lab-runs.md)), and the interactions, images and scrolling measured with what the browser reports ([ADR-0026](adr/0026-performance-live-measurements.md)).
- Gated load test with ramp, ceilings and safety stop ([ADR-0004](adr/0004-load-testing-only-on-verified-targets.md), [ADR-0027](adr/0027-load-generator-and-gate.md)).

Delivered in three pull requests:

| Part | Delivers |
|---|---|
| 8a | Lighthouse 13.8 in its own Chromium through the egress proxy, one to three runs per preset, each run counted as a load (`performance.core`): LCP with its element, subparts and request chain, CLS with the elements that moved, TBT with its long tasks, FCP, the LCP image's request, and the fixes Lighthouse estimates save the most |
| 8b | Image weight against rendered size, format and lazy loading from captures A, B and the phone's, with no load of its own (`performance.media-weight`); the slowest safe interaction on a phone with its CPU slowed 4 times, with its phases and the script behind it, tapped again to confirm (`performance.interaction`); DOM and heap growth over five scrolls (`performance.infinite-scroll`). Finding IDs unique across devices and presets |
| 8c | The load test on local or verified targets the user confirmed, with Node's own HTTP client on the approved addresses: ownership checked before the plan and again before the ramp, once per run; a ramp of 1 to 50 connections whose first step is the baseline, ceilings of 100 connections and 120 s, and a safety stop on errors above 5% or a p95 five times the baseline's (`performance.load-test`, `performance.load-capacity`) |

**Accepted when:** metrics are reported for the fixture site, the LCP element and its resource chain are identified, a load test against an unverified remote target is refused (tested), and the safety stop triggers against a deliberately slow local endpoint.

## 9. Optional Claude layer and skills

- Claude client, typed tools, structured outputs, refusal fallbacks and token accounting ([ADR-0002](adr/0002-deterministic-checks-with-optional-llm.md)).
- Model, effort and budget per agent read from `agents/`, escalation to Sonnet 5.5, hard budgets and cost per agent in the report ([ADR-0014](adr/0014-model-effort-and-token-budget-per-role.md)).
- Skills loader, vendored skills with `skills/skills-lock.json` checked in CI, and the project-authored skills ([ADR-0006](adr/0006-agent-skills-format-and-vendoring-policy.md)).
- Prompt composition from `agents/`, the skill registry, assignment rules, and drafting with validation, quarantine and promotion by the user ([ADR-0012](adr/0012-lead-managed-skills.md)).
- CI validation of vendored skills against `skills/skills-lock.json` (agent and project skill validation runs since stage 2).
- Short, cheap answers: each agent's prompt starts with the parts that do not change between runs (shared rules, role, skill list), so they are cached; an agent explains all its findings in one call; and references come from the check catalog, so Claude cites the check's sources instead of choosing its own.

Built in five pull requests:

- **9a, base:** the Claude caller with its attempt policy, budget accounting and cost per agent, roles read from `agents/`, the skills loader, and the six vendored skills with their lock ([ADR-0028](adr/0028-claude-client-attempt-policy.md)).
- **9b, specialists:** each specialist explains its findings in one batched call, with references from the catalog, a privacy test on every prompt, and "not explained (budget)" when the budget runs out ([ADR-0029](adr/0029-specialists-explain-findings.md)).
- **9c, lead:** skills assigned by rule, one plan review by the lead (promote a budget-skipped scenario, add a catalog skill, draft at most two skills), drafts validated by code, and prompt-injection tests ([ADR-0030](adr/0030-lead-reviews-plan-with-claude.md)).
- **9d, agent loop:** journeys the lead composes from the safe action vocabulary, validated by code and run by a generic runner in the console agent, and skills loaded as a tool ([ADR-0031](adr/0031-agent-loop-tools-and-journeys.md)).
- **9e, evaluations:** the draft policy measured on fixed honest and hostile drafts in `npm run check`, and `npm run eval:explain`, which compares Haiku 5.5 with Opus 5.5 at low effort and calibrates the token estimate and the cache price when the user runs it with credentials ([ADR-0032](adr/0032-evaluations.md)).

**Accepted when:** every test still passes without credentials, the lock check runs in CI, scenarios proposed by Claude pass the same validation as catalog scenarios and an unsafe proposal is rejected (tested), a draft skill with forbidden instructions is rejected and instructions injected in a fixture page never reach a draft (tested), synthetic personal data never appears in a report, prompt or draft (tested), with credentials the on-demand evaluations meet their thresholds on the fixture site, and an evaluation compares specialists on Haiku 5.5 against Opus 5.5 at low effort to confirm or change the default model.

## 10. `judge` agent

**Accepted when:** fixture pages get deterministic area scores and grades, `inconclusive` areas are excluded from the grade, a defect seen by several agents counts once, and every claim in a Claude-written verdict cites a finding ID that exists in the report.

## 11. Server, UI and report

- Fastify API with Server-Sent Events, bound to `127.0.0.1`.
- React UI: start a run, follow each agent live, read the report (site profile, plan with reasons, timeline, steps, findings, coverage, device matrix, skills used, privacy section, verdict), export JSON, HTML and JUnit.
- The live view is a test status report and the final report a test completion report, as ISO/IEC/IEEE 29119-3 defines them ([ADR-0019](adr/0019-check-catalog-and-results-model.md)): checks done against checks planned, what blocks progress, the checklist grouped by ISO/IEC 25010:2023 characteristic with each check's oracle and measurement, the device matrix, incidents, and what could not be checked.
- Visual design starts from the results-model mockup, locked in a `DESIGN.md` before the first screen is built. The `hallmark` skill builds the screens, and `impeccable` audits and polishes them before release, with `web-design-guidelines` on the source, all at development time. The report's order and wording follow `results-communication` ([ADR-0024](adr/0024-second-skills-review.md)).

Built in three pull requests:

- **11a, server:** the engine's real wiring, one run at a time, the API, the live stream over SSE with replay, the Host and Origin checks, report storage with retention and quota, and the JUnit export ([ADR-0034](adr/0034-local-server-api.md)).
- **11b, UI:** `DESIGN.md`, the three screens (start, live, report), and the standalone HTML export rendered from the same components as the report page ([ADR-0035](adr/0035-ui-and-html-export.md)).
- **11c, release checks:** end-to-end tests through the UI in Chromium, the tool validating its own report page with no failed check, and the design audits ([ADR-0036](adr/0036-ui-e2e-and-self-validation.md)). The audits used the Hallmark sweep and the `interface-guidelines` rules; what `impeccable` would audit (accessibility, performance, responsiveness) is covered by the tool's own agents, axe and Lighthouse included, in the self-validation. No screenshot is kept, so the device gallery left this stage.

**Accepted when:** end-to-end tests cover starting, following, reading and exporting a run, and the report page passes the tool's own validation.

**Audit on a real site, after stage 11:** the tool validated `https://www.youtube.com/` and each result was read against the site. Six defects in captures, profiling and navigation parity were fixed. The rubric now takes points once per failed check and none for review, and the report shows how the grade is computed, area by area ([ADR-0037](adr/0037-real-site-audit-and-rubric-per-check.md)).

**First feedback from use, before v1.0.0:** a dated login page got 92 (A), with full marks for its looks and no responsiveness result. What came out of it:

- Every failure lowers the grade, and an agent without a result holds it at B ([ADR-0042](adr/0042-every-failure-lowers-the-grade.md)).
- Old scripts that replace the browser's built-in functions no longer break the measurements, one refused value costs its check instead of its agent, and waiting for memory is no longer a failure.
- The design has its own grade, from 21 measured criteria and, when the user asks, a design critic that sees the page ([ADR-0043](adr/0043-design-grade-and-review.md)).
- The home page explains the tool, and the report is written for the owner of the site, in Portuguese and English ([ADR-0044](adr/0044-a-report-for-the-owner-of-the-site.md)).
- The tool has a palette, a color per grade, medals, a logo and its author's name, and the report downloads as PDF or HTML ([ADR-0045](adr/0045-brand-and-pdf.md)).
- The home page says that a run judges one page, never the whole site. The agents know what the page is for and which test techniques they apply ([ADR-0046](adr/0046-test-basis-by-page-type.md)), and slow runs stop repeating finished measurements ([ADR-0047](adr/0047-faster-runs-on-the-same-measurements.md)).
- The design scales are set on 200 popular Brazilian sites, corrected with people's ratings, and the report compares the page with them ([ADR-0048](adr/0048-design-scales-from-popular-sites.md)).

## 12. One-command start and v1.0.0

- `npm start` on a fresh clone checks the Node.js version, installs dependencies, downloads Chromium and WebKit after saying so, builds, starts the server and opens the browser.
- README with usage and screenshots.
- A changelog and the release `v1.0.0`.
- A Docker alternative based on Playwright's official image.

**Done:** `npm start`, proved by CI on the three systems ([ADR-0041](adr/0041-one-command-start.md)), and the README. **To do:** the changelog, the release and Docker.

**Accepted when:** CI proves the one-command start on fresh clones on Windows, macOS and Linux, and the release is tagged.

## After v1.0.0

Features for teams that validate sites for clients or gate releases on the result. Each one gets its own ADR before it is built.

- **A command-line interface for CI:** exit codes by status, and the JUnit export.
- **Comparison with an earlier run:** what is new, fixed or still failing, from the fingerprint of each check result ([ADR-0019](adr/0019-check-catalog-and-results-model.md)).
- **Several pages from a list the user provides,** one run per page. The tool still never crawls ([ADR-0010](adr/0010-accept-any-public-website.md)).
- **A report with the client's brand:** logo, colors and contact in the HTML export.
- **An MCP server:** coding assistants call the validator as a tool and get the summary and the incidents. It comes after the command-line interface and shares its entry point, keeps the same URL intake and guards, and marks page text in its answers as untrusted data, since its caller is a model. Built with the `mcp-builder` skill.
