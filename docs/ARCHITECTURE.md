# Architecture

This document describes how Agentic Site Validator is built: its components, the life of a validation run, the contract every agent follows, and the safety, privacy and resource guarantees. Decisions behind it are recorded in [`docs/adr/`](adr/).

## Goals and constraints

- **Validate one public page** across six areas (visual integrity, responsiveness, DOM testability, console, network, performance) and rate it.
- **Explain the run:** total duration, what each agent checked, the steps it took, how long it took and why it reached its verdict.
- **Run locally with one command.** No telemetry. Claude is optional; every check works without it.
- **Safe for the target:** single-page analysis, no crawling, load testing only on verified targets.
- **Safe for the user's machine:** bounded concurrency, timeouts, memory and disk limits.
- **Private by design (LGPD):** data minimization, redaction and local retention.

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
| `apps/web` | React UI: start a run, follow agents live, read and export the report. |
| `apps/server` | Fastify server bound to `127.0.0.1`: REST endpoints to start and cancel runs, Server-Sent Events for live progress, serves the UI and stored reports. |
| `packages/engine` | Everything that performs a validation. Usable without the UI, which keeps a future CLI and CI usage cheap. |
| `engine/orchestrator` | Runtime of the lead agent: reconnaissance, run plan, dispatch, supervision, consolidation. |
| `engine/agents` | The six specialist agents and the judge agent. |
| `engine/browser` | Playwright session pool, device profiles, readiness strategies, obstacle handling and in-page probes. |
| `engine/llm` | Optional Claude client, Agent Skills loader, prompt assembly, structured outputs, token accounting. |
| `engine/safety` | URL policy, ownership verification for load tests, redaction, resource guard. |
| `engine/report` | Report schema, scoring and exporters (JSON and standalone HTML). |
| `skills/` | Agent Skills in the open [Agent Skills format](https://agentskills.io/specification): vendored from upstream with provenance, plus project-authored ones. |
| `fixtures/site` | Local test site with known defects. Agents are tested against it on every pull request. |

## Life of a run

```mermaid
sequenceDiagram
  participant U as User
  participant L as Lead agent
  participant S as Specialist agents
  participant J as Judge agent
  U->>L: URL and options
  L->>L: URL policy and reconnaissance
  L->>L: Run plan: agents, order, budgets, briefs
  par Bounded parallel groups
    L->>S: Brief (objective, techniques, expected output, budget)
    S->>S: Preflight, checks, verification, retries
    S-->>L: Result (status, steps, findings, metrics)
  end
  L->>L: Supervise: retry, change strategy or mark inconclusive
  L->>J: Consolidated results
  J-->>L: Scores, grade, benchmark comparison, top fixes
  L-->>U: Report, live events, timings
```

1. **URL policy.** Only `http` and `https`. Private and loopback addresses are refused unless the user explicitly allows local targets. The URL is normalized and redirects are followed with a limit.
2. **Reconnaissance.** One navigation by the lead agent records the HTTP status, redirect chain, page type (static or single-page app), consent banners, bot challenges and authentication walls.
3. **Run plan.** The lead agent selects agents, orders them into parallel groups that respect the resource limits, and writes a brief for each one: objective, techniques to apply, expected output schema, time budget and retry budget.
4. **Specialists run.** Each agent records every step with its status, attempt number and duration.
5. **Supervision.** When an agent fails or times out, the lead agent retries with an alternative strategy, accepts partial results, or marks the area `inconclusive` with the reason. A blocked page is never reported as a broken page.
6. **Judgment.** The judge agent scores each area, compares the results with public benchmarks and writes the verdict.
7. **Persistence.** The report is saved locally and the UI receives the final event.

## Agent contract

Every agent receives a brief and returns a result. Both are validated with schemas at the boundary.

```ts
interface AgentBrief {
  agentId: AgentId;
  objective: string;
  techniques: string[];          // e.g. "re-check broken images after lazy load"
  expectedOutput: SchemaId;      // schema the result must satisfy
  budget: { timeMs: number; maxAttempts: number };
  recon: Reconnaissance;         // what the lead agent learned about the page
}

interface AgentResult {
  agentId: AgentId;
  status: 'passed' | 'issues' | 'inconclusive' | 'failed';
  startedAt: string;
  durationMs: number;
  attempts: number;
  steps: Step[];                 // name, status, attempt, durationMs, note
  findings: Finding[];
  metrics: Record<string, number>;
  llm?: { inputTokens: number; outputTokens: number };
}

interface Finding {
  id: string;
  agentId: AgentId;
  severity: 'critical' | 'major' | 'minor' | 'info';
  confidence: 'confirmed' | 'likely' | 'possible';
  title: string;                 // plain language
  description: string;
  evidence: Evidence[];          // selector, screenshot crop, request, console entry
  recommendation: string;
  references: string[];          // WCAG, web.dev, MDN, ...
  devices?: DeviceId[];
}
```

## Troubleshooting before a verdict

Agents treat their first observation as a hypothesis, not a verdict:

- **Readiness ladder.** Wait for `load`, then a bounded `networkidle`, then DOM stability (no mutations for a short window), then scroll to trigger lazy content. Each rung is a recorded step.
- **Obstacles.** Consent banners are dismissed with known patterns or hidden for screenshots, and the step is recorded. Bot challenges, authentication walls and geographic blocks are reported as such, never as site defects.
- **Verification.** A finding is `confirmed` only when it reproduces: a broken image is re-checked after lazy loading, a console error is re-observed on a second load, otherwise it is marked intermittent with lower confidence.
- **Retries.** Exponential backoff with jitter, per-step timeouts, and a per-agent circuit breaker. When the budget runs out, the agent returns `inconclusive` with the reason.
- **With Claude enabled,** a failed step is diagnosed by the model through typed, gated tools such as `dismiss_overlay`, `scroll_page`, `wait_for_selector` and `reload_with_strategy`. There is no shell tool, and navigation cannot leave the target origin.

## Optional LLM layer

See [ADR-0002](adr/0002-deterministic-checks-with-optional-llm.md).

- Claude is called through the official Anthropic TypeScript SDK and the Messages API, with the agent loop running locally, because the tools drive a local browser and the data must stay on the machine.
- Model `claude-opus-5-5` with adaptive thinking. Effort per role: lead `high`, specialists `low`, judge `high`.
- Agent results use structured outputs, validated again with schemas. Tools are typed and validated before they run.
- **Skills use progressive disclosure:** each agent's prompt carries only the name and description of its skills; the full `SKILL.md` loads when the agent activates the skill, and reference files only on demand. The stable prefix (system prompt and skill metadata) is cached, which keeps token usage low.
- **Data minimization:** only structured, redacted findings and small evidence snippets are sent. Screenshots are sent only if the user opts into vision review.
- Authentication comes from the user's environment (`ant auth login` or `ANTHROPIC_API_KEY`). The app never stores credentials.
- The report shows token usage per agent.

## Safety and privacy

| Concern | Guarantee |
|---|---|
| Target safety | One page per run, no crawling, a clear `User-Agent` suffix, `robots.txt` shown as information. Load testing is off by default and gated by ownership verification ([ADR-0004](adr/0004-load-testing-only-on-verified-targets.md)). |
| Personal data | Redaction of e-mail addresses, CPF and CNPJ numbers, phone numbers, card numbers, JWTs, API keys, `Authorization` and `Cookie` headers and URL tokens, before anything is stored or sent ([ADR-0005](adr/0005-local-first-privacy-and-lgpd.md)). |
| Retention | Reports stay on the machine, with a configurable retention limit and deletion from the UI. |
| User's machine | Bounded browser contexts, per-agent and global timeouts, a memory ceiling, screenshot size caps, a disk quota for reports and cleanup of temporary files. Downloads are blocked and browser permissions are denied. |
| Network exposure | The server listens on `127.0.0.1` only. |

## Report

- **Header:** URL, date, total duration, grade, whether Claude was used.
- **Timeline:** one bar per agent with duration and attempts.
- **Per agent:** steps with status and duration, findings with severity, confidence and evidence, metrics.
- **Devices:** screenshot gallery for the device matrix ([DEVICES.md](DEVICES.md)).
- **Verdict:** score per area, benchmark comparison and prioritized fixes.
- **Exports:** versioned JSON and a standalone HTML file.

## Repository layout

```text
apps/
  server/          Fastify API, SSE, static hosting
  web/             React + Vite UI
packages/
  engine/          orchestrator, agents, browser, llm, safety, report
skills/            Agent Skills (vendored and project-authored)
fixtures/
  site/            local site with known defects, used by tests
docs/              architecture, agents, skills, devices, roadmap, ADRs
```

## Testing strategy

| Level | Tool | What it proves |
|---|---|---|
| Unit | Vitest | Pure logic: scoring, redaction, URL policy, selector suggestions, retry policy. |
| Agent golden tests | Vitest + Playwright | Each agent finds the known defects in the fixture site and reports nothing on the clean page. |
| End-to-end | Playwright | The app works for a user: start a run, follow it live, read and export the report. |
| LLM evaluations | Fixture expectations | Claude-assisted agents keep their precision. They run on demand, since they cost tokens. |

CI runs lint, type checking, unit, golden and end-to-end tests, a license check and a dependency audit on every pull request.
