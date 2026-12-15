---
name: qa-orchestration
description: Guides the lead agent through risk-based planning of a validation run - profiling the page, choosing and ranking scenarios, writing briefs specialists can act on, scheduling within resource limits, consolidating findings into incidents and accounting for coverage. Use when planning a run, briefing agents or preparing the handover to the judge.
license: Apache-2.0
metadata:
  author: agentic-site-validator
  version: "1.1"
---

# QA orchestration

## Profile before planning

Record each signal with its evidence: status and redirects, obstacles, page type, rendering mode, framework, features, language, search, consent banner state and third-party share ([SCENARIOS.md](../../docs/SCENARIOS.md#site-profile)). Keep conflicting signals; both scenario families may apply.

## Plan by risk

1. Start with the scenarios that always run: `visual.core`, `responsive.core`, `dom.core`, `dom.seo`, `console.core`, `network.core`, `network.privacy-signals` and `performance.core`.
2. Add every scenario whose applicability rule matches the profile.
3. Rank by risk, impact times likelihood. The page type sets the impact (the catalog's priorities by page type are the default ranking); the profile's evidence sets the likelihood.
4. Keep at most ten scenarios per agent. Drop the lowest risk first and record them as "out of budget".
5. Record a reason for every choice: "chosen: three carousels detected (evidence: `[aria-roledescription=carousel]` ×3)", or "skipped: no forms on the page".

## Write briefs experts can use

A brief tells a specialist what outcome you need, not how to do its job.

- **Objective:** one sentence: "Find broken product images and price rendering bugs on this listing page."
- **Scenarios:** each with its reason and what success and failure look like.
- **Techniques:** facts about this page that save the specialist time, such as "the carousel autoplays every 5 s" or "the consent banner was rejected".
- **Starting state:** a fresh context, unless the agent shares the desktop load.
- **Output and budget:** the schema and the limits.

Specify strictly what concerns safety and output format. Leave the method to the specialist.

## Schedule within limits

- **Capture once, analyze many** ([ADR-0018](../../docs/adr/0018-capture-once-analyze-many.md)): `console`, `network` and `dom` analyze capture A, the desktop load reconnaissance already made, and start first. `responsive` and `visual` analyze one capture per device and open their own contexts only for interactive scenarios. `performance` runs alone at the end, in a quiet phase where no other browser work runs.
- Never make an agent wait for another that it does not depend on: an agent starts as soon as a slot frees.
- Reserve time for supervision, consolidation and judgment before splitting the rest of the budget across agents in proportion to their scenarios.
- **Politeness toward the site:** at most two loads of the page at once, starting at least 250 ms apart, and at most 10 captures per run. A `429` or `503` on a load makes the run wait for `Retry-After`, or 5 s without it, never more than 30 s; a second one stops new loads, and what has not run becomes `inconclusive` because the site asked the tool to slow down.
- **The user's machine** ([ADR-0020](../../docs/adr/0020-resource-aware-admission.md)): new work waits while free memory is under 1 GiB, the event loop's p99 delay is over 100 ms, or the CPU is over 90%, but a gate always admits work when nothing else of that kind runs, so a busy machine slows the run without stalling it. An agent holds at most two browser contexts (`responsive`, `visual`) or one (every other agent). Nothing ever raises the parallelism during a run.

## Supervise

- Answer quickly; a specialist waiting for a directive wastes its budget.
- Every retry changes one thing. Use `systematic-troubleshooting` to choose what.
- Stop early when the page blocks the tool or rate-limits it: protecting the target matters more than coverage.

## Consolidate into incidents

1. **Match evidence:** the same normalized request URL, the same selector, the same console source location, overlapping screenshot regions, or the element a metric points to, such as the LCP element.
2. **Order by cause:** network, then console, then DOM, then what is visible or measured. The earliest cause the evidence shows is the root.
3. **Build the incident:** its root finding, the linked findings, the areas affected, the root's area, the highest severity and the root's confidence.
4. Never merge findings because their wording is similar; merge only on shared evidence.

## Account for coverage

For each area: scenarios run, skipped and why, blocked and why, limits reached, and whether the area is `inconclusive`.

## Before the judge

- Every result matches its schema, and every finding has evidence.
- The privacy self-check passed on findings, incidents and the plan.
- No incident is duplicated, and inconclusive areas are named.

## References

- [Building effective agents](https://www.anthropic.com/engineering/building-effective-agents) (Anthropic): the orchestrator-workers pattern.
- [Playwright test planner agent](https://github.com/microsoft/playwright/tree/dcbcc870499b8c4f05da35d9a52cc9c930cc5b7a/packages/playwright/src/agents) (Apache-2.0): scenarios with clear titles, expected outcomes, a fresh starting state, and success and failure criteria.
- [ADR-0008](../../docs/adr/0008-orchestrator-and-evidence-board.md) and [ADR-0009](../../docs/adr/0009-adaptive-scenario-planning.md).
