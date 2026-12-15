# ADR-0021: Each agent gets niche knowledge as skills of measurable signals

- **Status:** Accepted
- **Date:** 2026-12-14
- **Builds on:** [ADR-0006](0006-agent-skills-format-and-vendoring-policy.md) (skills), [ADR-0012](0012-lead-managed-skills.md) (assigning skills), [ADR-0019](0019-check-catalog-and-results-model.md) (oracles and statuses)

## Context

The specialists knew their areas at the level of a checklist: what is broken. A designer, a frontend engineer, an accessibility specialist, an HTTP engineer, a performance engineer and a consumer lawyer notice more, and explain it in terms a team acts on: a line of 110 characters, the likely cause of a hydration mismatch, a CDN that never caches the HTML, a store with no cash price next to the product image.

Giving agents that knowledge has two risks. Prompts grow, and every call pays for them. And knowledge that is taste, outdated or wrong turns into false findings, which cost a team more than a missing one.

## Decision

### 1. Knowledge is written as signals with oracles

Every rule an agent learns names three things:

- **the signal** a run can measure: a computed style, a header, a console message, a request;
- **the oracle** that judges it ([ADR-0019](0019-check-catalog-and-results-model.md)): a standard such as WCAG, an RFC or a law, a consistency rule, or a heuristic;
- **the result.** A standard can fail a check; a heuristic yields `review`; a threshold the tool chose is labeled as the tool's.

Taste without a signal and an oracle is not knowledge, and stays out.

### 2. Facts come from primary sources

- The source is the standard, the law's text on planalto.gov.br, the vendor's documentation, or the framework's source code where documentation is silent, as for React's error codes, Svelte's production warnings, Chromium's internal HSTS redirect and Lighthouse's throttling constants.
- Every skill links its sources. The docs check validates internal links; `node scripts/docs/validate.ts --external` checks the external ones before a release.
- A fact that cannot be confirmed is left out, and a skill names the versions its framework facts hold for.

### 3. Progressive disclosure keeps prompts small

- An agent's prompt holds only the names and descriptions of its skills ([ADR-0012](0012-lead-managed-skills.md)). The body loads when needed, and detail for one framework, provider or country sits in a `references/` file that the body routes to.
- Knowledge about one technology loads only when reconnaissance detects it, through a `tech:<id>` condition.
- A skill may sit under several conditions of one agent, and loads once when any of them is met. The docs check still refuses a skill listed twice in one list, or both always and under a condition.

### 4. Skills inform, never authorize

Knowledge changes what an agent notices and how it explains it, never what it may do ([ADR-0006](0006-agent-skills-format-and-vendoring-policy.md), [ADR-0011](0011-typing-in-search-fields.md)). The WordPress skill never requests a WordPress endpoint; the HTTP skill never replays a request.

### 5. Legal knowledge is a signal, never advice

Skills that cite laws, such as the LGPD or Brazil's consumer rules for online stores, report `failed` only when a page plainly lacks what the text requires, and `review` whenever reading it takes judgment. Personal data, such as an individual seller's CPF, is reported as present, never quoted.

### What each agent knows now

| Agent | Knowledge added or corrected |
|---|---|
| `visual` | `ui-design-review`, `ux-heuristics`, `css-rendering-failures` |
| `responsive` | `mobile-browser-quirks`, `css-rendering-failures` |
| `dom` | `semantic-html-aria` |
| `console` | `framework-runtime-errors`, for React, Next.js, Gatsby, Vue, Nuxt, Angular, Svelte and jQuery |
| `network` | `http-delivery`; `nextjs-signals` and `wordpress-signals` by technology |
| `performance` | `lab-measurement-method`; `nextjs-signals` and `wordpress-signals` by technology |
| `visual` and `dom`, on stores | `ecommerce-quality`, with Brazil's consumer rules for stores selling there |
| `judge` | `site-rating-rubric`: incidents classified by ISO/IEC 25010:2023 sub-characteristic |
| `lead` | `qa-orchestration`: scheduling under [ADR-0018](0018-capture-once-analyze-many.md) and [ADR-0020](0020-resource-aware-admission.md) |

## Alternatives considered

- **Everything in the agent prompts.** Every call would pay for knowledge the page may not need, such as Angular's error codes on a WordPress site. Rejected.
- **Vendored skills for each area.** [ADR-0006](0006-agent-skills-format-and-vendoring-policy.md) allows them, and the vendored ones stay where they fit. The design-review skills evaluated were built to edit code ([SKILLS.md](../SKILLS.md#evaluated-and-rejected)), and none follows the oracle and status rules of ADR-0019. Rejected for this knowledge.
- **Relying on what the model already knows.** It cannot cite a source, may be out of date, and cannot be reviewed in a pull request. Rejected.

## Consequences

- Agents explain results in the vocabulary of whoever will fix them, and each rule points to its source.
- Skills need upkeep when standards and frameworks change. The metadata version tracks each skill's changes, and the external link check catches moved sources.
- Thirty-two skills now pass the docs check. Each new one adds a row to [SKILLS.md](../SKILLS.md) and must be used by an agent.
