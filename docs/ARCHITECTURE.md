# Architecture

This document describes how Agentic Site Validator is built: its components, the life of a validation run, how agents communicate, the contract every agent follows, and the safety, privacy and resource guarantees. Decisions behind it are recorded in [`docs/adr/`](adr/).

## Goals and constraints

- **Validate any public page** across six areas (visual integrity, responsiveness, DOM testability, console, network, performance) and rate it ([ADR-0010](adr/0010-accept-any-public-website.md)).
- **Adapt to each site:** agents choose their scenarios from the site's profile ([ADR-0009](adr/0009-adaptive-scenario-planning.md)).
- **Explain the run:** total duration, what each agent checked, the steps it took, how long it took and why it reached its verdict.
- **Run locally with one command.** No telemetry. Claude is optional; every check works without it.
- **Safe for the target:** single-page analysis, no crawling, only safe interactions, load testing only on verified targets.
- **Safe for the user's machine:** bounded concurrency, timeouts, memory and disk limits.
- **Private by design (LGPD):** one purpose, data minimization, redaction, no image of the page kept, no consent on anyone's behalf and local retention ([PRIVACY.md](PRIVACY.md)).

## System context

```mermaid
flowchart LR
  user([User]) --> ui[Local web app]
  ui <--> server[Local server<br/>127.0.0.1 only]
  server --> engine[Validation engine]
  engine --> browser[Chromium / WebKit<br/>via Playwright]
  browser --> site[(Target website)]
  engine -. optional, redacted findings only .-> claude[Claude API]
  engine -. optional .-> crux[Chrome UX Report API]
  engine --> store[(Local reports)]
```

## Components

| Component | Responsibility |
|---|---|
| `apps/web` | React UI on the locked design in `DESIGN.md`, in Portuguese and English (`src/i18n`): what the tool is, start a run, follow agents live, read and export the report. The HTML export renders the report page's own components into one file that loads nothing ([ADR-0035](adr/0035-ui-and-html-export.md)). |
| `apps/server` | Fastify server bound to `127.0.0.1`: REST endpoints to start and cancel runs, Server-Sent Events for live progress, serves the UI and stored reports. |
| `packages/engine` | Everything that performs a validation. Usable without the UI, which keeps a future CLI and CI usage cheap. |
| `engine/orchestrator` | Runtime of the lead agent: reconnaissance, run plan, dispatch, supervision, consolidation. |
| `engine/agents` | The six specialist agents, the judge and the design critic. |
| `engine/bus` | Typed messages, the run's event log, and the feed for live progress. |
| `engine/board` | The evidence board: run-scoped, append-only observations shared by all agents. |
| `engine/profile` | Reconnaissance and the site profiler: status, redirect chain, obstacles, page type, rendering mode, technologies, features and the element inventory, each conclusion with its evidence. Markers are data tables matched in the page by one function. |
| `engine/capture` | Captures ([ADR-0018](adr/0018-capture-once-analyze-many.md)): capture A from reconnaissance's own load, capture B for reproduction, capture I after the safe interactions and R to replay them, and one per device, each taken once and redacted before agents read it; capture A doubles as the desktop profile's. A capture holds the requests, with facts read from API bodies but never the bodies, the console, the cookies around the consent choice by name and flags, where the tool's own scroll, consent choice and search typing began, each script's main-thread time, and the layout: targets with what exempts them from WCAG 2.2 SC 2.5.8, the viewport meta tag, each element that makes the page scroll sideways with its likely cause, the text below 12 px and, on touch devices, what fixed and sticky elements cover while the page scrolls; the in-page readers; live sessions, one load each, for what a capture cannot answer, such as the width where an overflow starts; politeness toward the target, with at most two loads at once, 250 ms between starts, `Retry-After` on a `429` or `503` and a stop at the second, or after two blocked loads in a row. |
| `engine/analyzers` | Analyzers: pure functions from a capture to check results and findings, which run in golden tests on stored captures (`fixtures/captures`) and in worker threads alike; confirmation by reproduction on another load ([ADR-0022](adr/0022-proactive-agents.md)). |
| `engine/specialists` | The specialist agents: each runs the scenarios of its brief over the run's captures with its analyzers, reports each check as it concludes, and confirms what it finds on another load. |
| `engine/checks` | The check catalog with each check's oracle, thresholds and quality characteristic, the judging of a measurement into a status, result fingerprints and the agent status derived from checks ([ADR-0019](adr/0019-check-catalog-and-results-model.md), [CHECKS.md](CHECKS.md)). |
| `engine/scenarios` | The scenario catalog, the risk-based planner, the click and search field classifiers, and the executor of the safe action vocabulary, the only path by which an agent acts on a page. |
| `engine/browser` | Playwright session pool, device profiles, readiness ladder, consent banners, masked screenshots, obstacle handling and in-page probes. The shared page load uses the `desktop-24` profile, the most used desktop resolution. |
| `engine/claude` | Optional Claude client: roles from agent definitions, the attempt policy, structured outputs, token accounting and cost, and the skills loader ([ADR-0028](adr/0028-claude-client-attempt-policy.md)). Specialists explain their findings in one batched call after their code decides; only the description and recommendation change ([ADR-0029](adr/0029-specialists-explain-findings.md)). |
| `engine/skills` | Skill assignment by the rules in `agents/`, and validation of skills drafted by the lead ([ADR-0012](adr/0012-lead-managed-skills.md), [ADR-0030](adr/0030-lead-reviews-plan-with-claude.md)). Local skills and the drafts folder arrive with the server. |
| `engine/safety` | URL intake and public address check, the address-pinning egress proxy ([ADR-0016](adr/0016-address-pinning-egress-proxy.md)), network and navigation guards, ownership verification for load tests, redaction, resource guard, and the admission gates for memory, CPU and the event loop ([ADR-0020](adr/0020-resource-aware-admission.md)); CPU-heavy analyzers run in worker threads (`engine/core`). |
| `agents/` | Agent definitions: shared rules and one prompt per agent, with frontmatter for context, safety classes, scenarios, skills and budget. |
| `engine/report` | Report schema, scoring and exporters (JSON, JUnit, and PDF from the UI's HTML). |
| `skills/` | Agent Skills in the open [Agent Skills format](https://agentskills.io/specification): vendored from upstream with provenance, plus project-authored ones. |
| `fixtures/site` | Local test site with known defects and one page per page type. Agents are tested against it on every pull request. |

## Life of a run

```mermaid
sequenceDiagram
  autonumber
  actor U as User
  participant L as Lead agent
  participant B as Evidence board
  participant S as Specialist agents
  participant J as Judge agent
  U->>L: URL or domain
  L->>L: URL intake and public address check
  L->>B: recon.completed (site profile)
  L->>L: plan.created (scenarios, budgets, reasons)
  par In parallel within the resource limits, performance alone at the end
    L->>S: agent.brief
    S->>B: board.observation
    B-->>S: observations from other agents
    S-->>L: agent.help (when blocked)
    L->>S: lead.directive
    S-->>L: agent.result (findings, metrics, coverage)
  end
  L->>L: Consolidation into incidents
  L->>J: Incidents, metrics and coverage
  J-->>L: judge.verdict
  L-->>U: Report and live timeline
```

1. **URL intake.** A full URL or a bare domain is normalized. Every resolved address must be public, and the check repeats on each redirect; local targets need an explicit opt-in ([ADR-0010](adr/0010-accept-any-public-website.md)).
2. **Reconnaissance.** One navigation by the lead agent records the HTTP status, redirect chain, consent banners, bot challenges and authentication walls, and builds the **site profile**: page type, rendering mode, languages, technology and features, each with its evidence. The load is kept as **capture A**, which the `shared-load` agents analyze instead of loading the page again ([ADR-0018](adr/0018-capture-once-analyze-many.md)).
3. **Plan.** When the run asks for a load test, the lead first verifies the target and asks the user to confirm its summary; only then does the plan include it ([ADR-0027](adr/0027-load-generator-and-gate.md)). The lead selects the applicable scenarios from the [catalog](SCENARIOS.md), ranks them by risk, sets each agent's concurrency mode and dispatch order ([ADR-0015](adr/0015-agent-scheduling-by-concurrency-mode.md)), and writes a brief for each one: objective, scenarios, techniques, expected output schema, time budget per attempt and retry budget. The plan records why each scenario was chosen or skipped.
4. **Specialists run.** Each agent runs its scenarios: it analyzes the captures, which the lead takes once per page state, and drives a live page only for interactive scenarios. It concludes each **check** of the [catalog](adr/0019-check-catalog-and-results-model.md) with an oracle and one of five statuses, adds follow-ups to scope findings, publishes observations to the board, reads the observations of others to correlate evidence, and records every step with its status, attempt number and duration.
5. **Supervision.** When an agent asks for help, fails or times out, the lead answers with a directive: retry with an alternative strategy, skip a scenario, accept partial results, or mark the area `inconclusive` with the reason. A blocked page is never reported as a broken page.
6. **Consolidation.** The lead groups findings that share evidence (the same URL, selector or console entry) into incidents, so one root cause is not counted twice.
7. **Judgment.** The judge gives the page two grades by code, from the rubric in `site-rating-rubric`: a technical one that every failure lowers ([ADR-0042](adr/0042-every-failure-lowers-the-grade.md)) and a design one from measured criteria. When the user asked for it, the design critic first looks at images of the page, and its rating is half of the design grade ([ADR-0043](adr/0043-design-grade-and-review.md)). With Claude on, Claude may write the letter that opens the report, and code keeps it only when every sentence cites something that exists ([ADR-0033](adr/0033-judge-scores-by-code.md)).
8. **Persistence.** The report is saved locally and the UI receives the final event.

**Live progress and stopping early.** A listener on the event bus receives every event as it is published, which is how the UI follows a run. The user can cancel a run, and every run stops at a 15-minute deadline: running agents stop at once, agents that have not started never start, and the report, with the status `cancelled`, keeps the profile, the plan and every result that came in.

## How agents communicate

Agents never call each other ([ADR-0008](adr/0008-orchestrator-and-evidence-board.md)):

- **Coordination is hub and spoke.** Only the lead sends briefs and directives; specialists report steps, requests for help and results back to it.
- **Evidence is shared on the board.** Observations are typed and append-only. Any agent can publish them and read those of others, for example to link a broken image to the failed request for it.
- **Every message is typed and logged** with the run ID, sender, sequence number and timestamp. The live UI and the report's timeline come from the same event log, after redaction. The log stays bounded: past 500 per sender, steps and observations still reach the live UI but are no longer logged, and the report counts them. Steps stay in each agent's result.

| Message | From → to |
|---|---|
| `run.started`, `plan.created`, `run.completed` | lead → bus |
| `recon.completed` | lead → board |
| `agent.brief`, `lead.directive` | lead → specialist |
| `agent.step`, `check.result` | specialist → bus |
| `board.observation` | any agent → board |
| `agent.help`, `agent.result` | specialist → lead |
| `judge.verdict` | judge → lead |
| `skill.assigned`, `skill.drafted`, `skill.rejected` | lead → bus |

## Agent contract

Every agent receives a brief and returns a result. Both are validated with schemas at the boundary.

```ts
interface AgentBrief {
  agentId: AgentId;
  objective: string;
  scenarios: ScenarioRef[];      // chosen by the lead, with the reason
  techniques: string[];          // of its planned scenarios, e.g. "boundary value analysis: first and last slide" (ADR-0046)
  skills: SkillRef[];            // assigned skills, each with its source and reason
  expectedOutput: SchemaId;      // schema the result must satisfy
  budget: { timeMs: number; maxAttempts: number; maxFollowUps: number };
  profile: SiteProfile;          // what reconnaissance learned about the page
}

interface AgentResult {
  agentId: AgentId;
  status: 'passed' | 'issues' | 'inconclusive' | 'failed';
  reason?: string;               // required when inconclusive or failed
  startedAt: string;
  durationMs: number;
  attempts: number;
  steps: Step[];                 // name, status, attempt, durationMs, note
  findings: Finding[];
  metrics: Record<string, number>;
  coverage: Coverage;            // scenarios run, skipped and why, caps reached
  checks: CheckResult[];         // one per check and device; the status derives from them (CHECKS.md)
  llm?: { inputTokens: number; outputTokens: number };
}

interface Finding {
  id: string;
  agentId: AgentId;
  severity: 'critical' | 'major' | 'minor' | 'info';
  confidence: 'confirmed' | 'likely' | 'possible';
  title: string;                 // plain language
  description: string;
  evidence: Evidence[];          // selector, request, console entry, note
  recommendation: string;
  references: Reference[];       // { source: 'WCAG 2.2', clause: '1.4.10', url }, at most 5
  scenarioId?: string;
  checkId?: string;              // the check it explains; absent for exploration
  devices?: DeviceId[];
}

interface Observation {
  id: string;
  type: ObservationType;         // e.g. 'network.request.failed', 'console.error'
  source: AgentId;
  data: unknown;                 // validated by the schema for its type
  at: string;
}
```

## Troubleshooting before a verdict

Agents treat their first observation as a hypothesis, not a verdict:

- **Readiness ladder.** Wait for `load`, then a bounded quiet period with no new requests, measured by the tool (Playwright discourages its own `networkidle` state), then DOM stability (no mutations for a short window), then scroll to trigger lazy content. Each rung is a recorded step.
- **Obstacles.** Consent banners are rejected when they offer a "reject" or "necessary only" control, otherwise hidden for screenshots, and never accepted ([ADR-0013](adr/0013-privacy-rules-for-agents.md)). The step is recorded. Bot challenges, authentication walls and geographic blocks are reported as such, never as site defects.
- **Verification.** A finding is `confirmed` only when it reproduces: a broken image is re-checked after lazy loading, a console error is re-observed on a second load, otherwise it is marked intermittent with lower confidence.
- **Follow-ups.** An agent scopes a finding with bounded follow-up scenarios, such as finding the exact width where a layout breaks.
- **Asking for help.** A blocked agent sends `agent.help`, and the lead answers with a directive instead of letting the agent guess.
- **Retries.** Exponential backoff with jitter, within the agent's retry budget. The time budget is per attempt: an attempt that runs out of time is recorded, and the next one gets 30% more time, with the browser waits scaled the same way ([ADR-0017](adr/0017-capacity-escalation-after-limit-failures.md)). An output that breaks the agent contract is a bug and is not retried. When the budgets run out, the agent returns `inconclusive` with the reason. It keeps the lab runs and live sessions already finished ([ADR-0047](adr/0047-faster-runs-on-the-same-measurements.md)).
- **With Claude enabled,** a failed step is diagnosed by the model through typed, gated tools such as `dismiss_overlay`, `scroll_page`, `wait_for_selector` and `reload_with_strategy`. There is no shell tool, and navigation cannot leave the target page.

## Optional LLM layer

See [ADR-0002](adr/0002-deterministic-checks-with-optional-llm.md).

- Claude is called through the official Anthropic TypeScript SDK and the Messages API, with the agent loop running locally, because the tools drive a local browser and the data must stay on the machine.
- **Model and effort per role** ([ADR-0014](adr/0014-model-effort-and-token-budget-per-role.md)): lead on `claude-opus-5-5` at `high` effort, judge on `claude-sonnet-5-5` at `medium`, specialists on `claude-haiku-5-5` at `low`, with escalation of a single task to `claude-sonnet-5-5` after two invalid outputs or a request for help, and the design critic, when asked for, on `claude-opus-5-6` at `medium`. Thinking is adaptive on all of them.
- **Token budgets:** each agent has a maximum output per call and a token budget per run. Claude is called only when there are findings to explain or an ambiguity to resolve, with one batched call per agent. When a budget runs out, the remaining findings stay deterministic and are marked as not explained. A refused, truncated or invalid answer, or an API error, never fails the run ([ADR-0028](adr/0028-claude-client-attempt-policy.md)).
- Agent results use structured outputs, validated again with schemas. Tools are typed and validated before they run.
- Each agent's prompt is composed from `agents/shared.md`, its definition, its skills' names and descriptions, and the brief, in that order, so the stable prefix is cached.
- The lead may add catalog skills to an agent and draft new skills, which code validates before use ([ADR-0012](adr/0012-lead-managed-skills.md)).
- The lead may compose new scenarios from the safe action vocabulary. They pass the same schema and safety validation as catalog scenarios before they run ([ADR-0009](adr/0009-adaptive-scenario-planning.md)).
- **Skills use progressive disclosure:** each agent's prompt carries only the name and description of its skills; the full `SKILL.md` loads when the agent activates the skill, and reference files only on demand. The stable prefix (system prompt and skill metadata) is cached, which keeps token usage low.
- **Data minimization:** only structured, redacted findings and small evidence snippets are sent. Images of the page are sent only when the user asks for the design critic's opinion in that run, with every form field covered.
- Authentication comes from the user's environment (`ant auth login` or `ANTHROPIC_API_KEY`). The app never stores credentials.
- The page says what Claude cost in the run, and the JSON export has the tokens, cache hits, escalations and cost of each agent.

## Safety and privacy

| Concern | Guarantee |
|---|---|
| Private network | Only public addresses, checked at intake, on every redirect and on every connection the browser opens: the browser reaches the network only through an egress proxy that connects to the address it checked, so DNS rebinding cannot reach the user's network. Local targets need an explicit opt-in ([ADR-0010](adr/0010-accept-any-public-website.md), [ADR-0016](adr/0016-address-pinning-egress-proxy.md)). |
| Target safety | One page per run, no crawling, a `User-Agent` that names the tool, `robots.txt` shown as information. At most two loads of the page at once, each until its page settles, and a `429` or `503` slows the run down ([ADR-0018](adr/0018-capture-once-analyze-many.md)). Bot protections are reported, never evaded. Load testing is off by default and gated by ownership verification ([ADR-0004](adr/0004-load-testing-only-on-verified-targets.md)). |
| Interactions | Only the safe action vocabulary: no form submission, no navigation away, no clicks on purchase, account or delete controls. After the page load, requests that could change data are aborted ([ADR-0009](adr/0009-adaptive-scenario-planning.md)). |
| Search typing | Only in fields classified as search, only two neutral terms, never Enter or a suggestion click. A navigation guard stops any page change and keeps the current document ([ADR-0011](adr/0011-typing-in-search-fields.md)). |
| Skills | Skills add knowledge, never permissions. Drafted skills are validated for format, forbidden instructions, personal data and copied page text before use ([ADR-0012](adr/0012-lead-managed-skills.md)). |
| Consent | Optional cookies are never accepted; banners are rejected or hidden ([ADR-0013](adr/0013-privacy-rules-for-agents.md)). |
| Personal data | Redaction of e-mail addresses, CPF and CNPJ numbers, phone numbers, card numbers, JWTs, API keys, `Authorization` and `Cookie` headers, URL tokens, personal-data query parameters and IP addresses, before anything is stored or sent. Form and cookie values and response bodies are never kept. Images of the page cover every form field and are never kept ([ADR-0005](adr/0005-local-first-privacy-and-lgpd.md), [ADR-0013](adr/0013-privacy-rules-for-agents.md)). |
| Retention | Reports stay on the machine, with a configurable retention limit and deletion from the UI. |
| User's machine | Bounded browser contexts, per-agent and global timeouts, new work that waits while the machine has less than 1 GiB free or its CPU or the engine's event loop is saturated (unless nothing else is running, so a run slows down but never stalls; [ADR-0020](adr/0020-resource-aware-admission.md)), a memory ceiling for this process that grows by 30% at most twice and only when the machine has the free memory ([ADR-0017](adr/0017-capacity-escalation-after-limit-failures.md)), and past which an agent waits for the others to end ([ADR-0042](adr/0042-every-failure-lowers-the-grade.md)), image size caps, a disk quota for reports and cleanup of temporary files. Downloads are blocked and browser permissions are denied. |
| Network exposure | The server listens on `127.0.0.1` only, answers only to its own names in the `Host` header, and takes changes only as JSON from its own pages, against DNS rebinding and cross-site forms ([ADR-0034](adr/0034-local-server-api.md)). |

## Report

One report serves two readers ([ADR-0044](adr/0044-a-report-for-the-owner-of-the-site.md)). The page explains it to the owner of the site, in Portuguese or English. The exports carry every fact, for a team or a tool.

**On the page,** from the answer to the proof:

1. **Cover:** the technical and the design grade, what weighs the most in each, what is already good, the grades the first fixes lead to, and a warning when something was not checked.
2. **Where to start:** up to five fixes, each with what happens to a visitor, why it matters, how to fix it and the points it gives back.
3. **Design,** by facet: simplicity, variety, color and craft, and the design critic's opinion when there is one.
4. **Technical part:** by ISO/IEC 25010:2023 characteristic, by screen of the [device matrix](DEVICES.md) and by problem, each explained once with its evidence folded.
5. **How it was evaluated:** the standards, the rules of the grades with their numbers, and the limits.
6. **The record,** folded: every criterion with its result and source, the five stages of ISO/IEC 25040, the profile and plan with reasons, the timeline, the steps of each agent, the skills, the environment and the privacy note.

The page shows no picture of the site.

**In the JSON export:** all of the above plus what the page leaves out:

- **Per agent:** steps with status and duration, findings with severity, confidence and evidence, metrics and coverage.
- **Checks:** every result per device, with its measurement and status: passed, failed, review, inconclusive or not applicable ([ADR-0019](adr/0019-check-catalog-and-results-model.md)).
- **Quality measures:** pass rate, evaluation and scenario coverage, confirmation rate, conformance gaps per standard, a rating per characteristic and a release recommendation with its reasons, each ratio with its numerator and denominator ([QUALITY-MODEL.md](QUALITY-MODEL.md)).
- **Verdict:** what each failure and each criterion took from its grade, and the grade without it.
- **Privacy and Claude:** redactions by type, whether Claude was used, and the tokens, escalations and cost of each agent.

**Exports:** versioned JSON, a standalone HTML file that loads nothing and runs no script, a PDF printed from that file, and JUnit XML for CI ([ADR-0045](adr/0045-brand-and-pdf.md)). A report saved by an earlier version opens too: it is graded again by the current rules, and says which grade it had.

## Repository layout

```text
apps/
  server/          Fastify API, SSE, static hosting
  web/             React + Vite UI
packages/
  engine/          core, schemas, safety, messaging, resilience,
                   orchestrator, report; agents, browser, profile,
                   scenarios and llm arrive in later stages
agents/            agent definitions and shared rules
skills/            Agent Skills (vendored and project-authored)
fixtures/
  site/            local site with known defects and one page per page type
docs/              architecture, agents, scenarios, skills, devices, roadmap, ADRs
```

## Testing strategy

| Level | Tool | What it proves |
|---|---|---|
| Unit | Vitest | Pure logic: URL intake, address checks, scoring, redaction, click and search field classification, planning, skill assignment and draft validation, selector suggestions, retry policy. |
| Privacy golden test | Vitest + Playwright | Synthetic personal data seeded in the fixture site never appears in a report, a prompt or a drafted skill. |
| Agent golden tests | Vitest + Playwright | Each agent finds the known defects in the fixture site and reports nothing on the clean page. |
| Planning tests | Vitest + Playwright | Each fixture page type produces the expected site profile and plan, and unsafe elements are never clicked. |
| End-to-end | Vitest + Playwright | The app works for a user: start a run, follow it live, read and export the report, with a clean browser console ([ADR-0036](adr/0036-ui-e2e-and-self-validation.md)). |
| Self-validation | Vitest + the engine | The tool validates its own report page with no failed check. |
| LLM evaluations | Fixture expectations | Claude-assisted agents keep their precision. They run on demand, since they cost tokens. |

CI runs lint, type checking, unit, golden, planning and end-to-end tests, a license check and a dependency audit on every pull request.
