# ADR-0009: Agents plan their scenarios from the site profile

- **Status:** Accepted
- **Date:** 2026-12-13
- **Amended by:** [ADR-0011](0011-typing-in-search-fields.md), which lets agents type in search fields

## Context

Sites break in different ways. An online store, a news article, a single-page app, a documentation site and a landing page each have their own typical defects. A fixed list of checks either misses what matters for a site or spends time on checks that do not apply.

The agents must have the autonomy to decide what to validate on each site, while staying safe for the site and for the user's machine.

## Decision

### 1. Site profile

Reconnaissance builds a profile of the page from deterministic signals, and records the evidence for each one:

- **Page type:** product, product listing, article, documentation, landing page, web app or form-centric page, from schema.org data, the Open Graph type and the DOM structure.
- **Technology:** framework fingerprints (such as Next.js, Nuxt, Angular or WordPress) and the rendering mode (static, server-rendered or client-rendered).
- **Features:** forms, menus, tabs, accordions, dialogs, carousels, lazy-loaded media, infinite scroll, video, iframes, a language switcher, a consent banner and the share of third-party requests.

### 2. Scenario catalog

A scenario is a typed, declarative definition: an ID, the agent that runs it, an applicability rule over the site profile, a safety class, steps from the safe action vocabulary, the observations it expects, a budget and a priority. Core scenarios run on every site; the others run when their rule matches. The catalog is documented in [SCENARIOS.md](../SCENARIOS.md).

### 3. Risk-based planning

The lead selects the applicable scenarios and ranks them by risk: the impact of a defect on that type of page times the likelihood suggested by the profile. Budgets go to the highest risks first. The plan records why each scenario was chosen or skipped, and the report shows it.

### 4. Autonomy inside each agent

Each specialist works in a loop: observe, form a hypothesis, verify it, decide. Within its budget, it may:

- **add follow-up scenarios** to scope a finding, such as finding the exact width where an overflow starts, re-checking an image at another pixel ratio, or replaying an interaction to confirm a console error;
- **ask the lead for help** when it is blocked (`agent.help`), and follow the lead's answer (`lead.directive`) ([ADR-0008](0008-orchestrator-and-evidence-board.md));
- **report its coverage:** what ran, what was skipped and why (not applicable, out of budget, or blocked).

### 5. Safe action vocabulary

Scenarios can only scroll, hover, press Escape, resize the viewport, wait, and click elements classified as UI controls: menu toggles, tabs, accordion headers, `details` summaries, carousel arrows, and the buttons that open or close dialogs.

A click is refused when the element:

- is a link to another page or has a `download` attribute;
- is a submit button or sits inside a form;
- has an accessible name that matches the multi-language deny list, such as "buy", "pay", "checkout", "add to cart", "delete", "subscribe", "log in", "sign up", "comprar", "pagar", "adicionar ao carrinho", "excluir", "assinar", "entrar" or "cadastrar".

Submitting forms, downloading files and leaving the page are never allowed. Typing is allowed only in fields classified as search, under the rules of [ADR-0011](0011-typing-in-search-fields.md).

### 6. Network guard during interactions

After the initial page load, the browser aborts every request that is not `GET`, `HEAD` or `OPTIONS`, except GraphQL operations recognized as queries. An aborted request is reported as blocked by the safety policy, never as a failure, and the checks that depend on it become `inconclusive`.

### 7. Scenarios proposed by Claude

When Claude is enabled, the lead may also compose new scenarios from the same vocabulary, based on the redacted site profile and element inventory. A proposed scenario must pass schema validation and the safety rules above before it runs. Free-form code is never executed.

### 8. Bounded autonomy

Each run caps the number of scenarios per agent (10 by default), follow-ups per finding (3) and interactions per scenario (20), within the global time budget.

## Alternatives considered

- **A fixed list of checks.** Predictable but blind to what each site needs. Rejected, although the core scenarios keep a predictable baseline on every site.
- **Free exploration driven by a model.** The most flexible, but unsafe for the target, different on every run, expensive, and unusable without Claude. Rejected.
- **Crawling more pages.** More coverage, but it breaks the single-page scope that keeps the tool safe for targets. Out of scope.

## Consequences

- Runs on different sites execute different scenarios, and the report explains why.
- Without Claude, adaptation is rule-based and testable: each fixture page type must produce its expected plan.
- Every new scenario must declare its applicability rule and safety class, and comes with a fixture test.
- Defects behind forms, logins or multi-step flows stay out of reach by design, and the report lists them as not covered.
