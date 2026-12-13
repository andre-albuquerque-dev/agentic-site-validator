# Agents

Eight agents validate a page: one lead, six specialists and one judge. This document specifies what each one does, how it troubleshoots, what it returns and which [skills](SKILLS.md) it uses. The runtime contract (briefs, results, findings) is in [ARCHITECTURE.md](ARCHITECTURE.md#agent-contract).

## Rules every agent follows

1. **Evidence or it did not happen.** Every finding carries evidence: a selector, a screenshot crop, a request or a console entry. A finding without evidence is dropped.
2. **Verify before the verdict.** First observations are hypotheses. A finding becomes `confirmed` only when it reproduces. Otherwise it stays `likely` or `possible`.
3. **Blocked is not broken.** Bot challenges, authentication walls and geographic blocks are reported as such, never as site defects.
4. **Stay within budget.** Each agent has a time budget and a maximum number of attempts. When they run out, it returns `inconclusive` with the reason instead of guessing.
5. **Explain in plain language.** Each finding says what is wrong, why it matters, how to fix it, and links a reference (WCAG, web.dev, MDN, Playwright docs).
6. **Observe, don't interfere.** Agents never submit forms, never replay requests that change data, and never leave the target origin.

## Overview

| Agent | Area | Runs | Claude adds |
|---|---|---|---|
| `lead` | Orchestration | First and throughout | Adaptive plan, briefs, failure diagnosis |
| `visual` | Visual integrity | Parallel group | Optional screenshot review (vision, opt-in) |
| `responsive` | Responsiveness | Parallel group | Cross-device interpretation |
| `dom` | DOM and testability | Parallel group | Naming of selector suggestions |
| `console` | Console | Parallel group | Root-cause explanations |
| `network` | Network | Parallel group | API failure diagnosis |
| `performance` | Performance and stress | Alone, to keep metrics clean | Prioritized optimization advice |
| `judge` | Rating | Last | Evidence-grounded verdict |

## `lead`: orchestration

**Mission:** plan the run, brief each specialist, supervise and consolidate.

**Reconnaissance** (one navigation): HTTP status, redirect chain, page type (static or single-page app), consent banner, bot challenge, authentication wall, `robots.txt` (informational).

**Planning techniques:**
- Risk-based ordering. A single-page app gets a longer readiness ladder, a consent banner is dismissed before visual checks, and a bot challenge stops the run with a clear explanation.
- Parallel groups under the resource limits. `console`, `network` and `dom` share one desktop page load. `responsive` and `visual` use their own contexts. `performance` runs alone, because parallel load would distort its measurements.
- Each brief states the objective, the techniques to apply, the expected output schema and the budget.

**Supervision:** when a specialist fails or times out, the lead retries with an alternative strategy (a different readiness rung or a fresh context), accepts partial results, or marks the area `inconclusive` with the reason.

**Skills:** `qa-orchestration` (project), `web-quality-audit` (addyosmani).

## `visual`: visual integrity

**Mission:** find broken design, broken images and elements, and error messages visible to users.

**Checks:**
- Broken images: `img` elements that finished loading with `naturalWidth === 0`, failed `srcset` candidates, CSS background images whose requests failed (correlated with the network log).
- Broken icons and fonts: icon fonts or SVG sprites that did not load, fonts that fell back.
- Visible error text: multi-language patterns such as "error", "erro", "404", "500", "something went wrong", "algo deu errado", plus rendering bugs such as `undefined`, `NaN`, `[object Object]`, `null`, unresolved template syntax and leftover placeholder text.
- Layout: overlapping text or interactive elements, clipped text (overflow hidden without an ellipsis), elements pushed outside the viewport, zero-size interactive elements, empty sections, broken embeds.
- Accessibility signals that show as visual defects (axe-core): low contrast, images without text alternatives.

**Troubleshooting:** re-check after scrolling and a short idle period to rule out lazy loading; take two screenshots to rule out animation artifacts.

**Claude (opt-in vision review):** reviews screenshots for subjective breakage the rules cannot catch, returning location, description and confidence.

**Skills:** `web-design-guidelines` (Vercel), `accessibility` (addyosmani), `visual-defect-detection` (project).

**References:** WCAG 2.2 SC 1.1.1, 1.4.3 and 1.4.10; MDN `HTMLImageElement.naturalWidth`.

## `responsive`: responsiveness

**Mission:** check the page on the [device matrix](DEVICES.md): Galaxy S25, Galaxy S25 Ultra, iPad Air (5th gen), iPhone 17, iPhone 16 Pro Max, and 19", 24" and 32" screens.

**Checks per device:**
- Horizontal overflow (`scrollWidth` larger than the viewport) and the elements that cause it.
- Viewport meta tag present and not blocking zoom (`user-scalable=no` or `maximum-scale=1`).
- Touch targets of at least 24×24 CSS pixels (WCAG 2.2 SC 2.5.8).
- Legible text: no body text below 12 px on phones.
- Fixed or sticky elements covering too much of the viewport.
- Content or navigation that exists on desktop but cannot be reached on smaller screens.
- Images scaled far below their intrinsic size, which wastes bandwidth.
- Above-the-fold and capped full-page screenshots for the gallery.

**Engines:** WebKit for Apple devices and Chromium for Android and desktop, as in Playwright's device registry. WebKit emulation is close to Safari but not identical, and the report says so.

**Troubleshooting:** compare devices to tell breakpoint-specific problems from global ones; re-run a device that failed in a fresh context.

**Skills:** `responsive-audit` (project), `web-design-guidelines` (Vercel).

**References:** WCAG 2.2 SC 1.4.4, 1.4.10 and 2.5.8; MDN viewport meta tag; web.dev responsive design.

## `dom`: DOM and testability

**Mission:** audit the HTML and suggest `id`, `data-testid` and class names that make the page testable.

**Checks:**
- Structure: duplicate IDs, invalid nesting (an interactive element inside another), missing `lang` and `title`.
- Semantics: landmarks, heading order, lists, `div` or `span` elements used as buttons, form labels, input types and `autocomplete`.
- Accessibility tree (axe-core).

**Testability analysis:**
- Inventory every interactive element and find its most resilient locator, following Playwright's priority: role and accessible name, label, placeholder, text, test id, and only then CSS.
- Flag elements without a stable locator: no accessible name, no `id` or `data-testid`, only generated class names (CSS-in-JS hashes or long utility-class chains).
- Suggest a `data-testid` in kebab-case derived from context and accessible name (for example `checkout-submit-button`), an `id` only where a label or anchor needs it, and semantic class names where classes are hashed.
- Each suggestion shows the current selector, the proposed attribute, the reason, and a Playwright locator example.

**Metric:** testability score, the share of interactive elements with a resilient locator.

**Skills:** `testability-selectors` (project), `playwright` (OpenAI), `accessibility` (addyosmani).

**References:** Playwright locators and best practices; Testing Library query priority; WAI-ARIA Authoring Practices.

## `console`: console errors and warnings

**Mission:** surface every console error and warning, explained clearly.

**Collects:** console errors and warnings, uncaught exceptions, unhandled promise rejections, Content Security Policy violations, and Chrome DevTools issues (mixed content, cookies, CORS, deprecated features) through the DevTools Protocol.

**Analysis:**
- Deduplicate by normalized message and source location, and group by origin (first party or third party).
- Severity: an uncaught first-party exception is `major`; a third-party warning is `minor` or `info`.
- Plain-language explanation: what it means, the likely cause and how to fix it, with an MDN reference.

**Troubleshooting:** a second load separates persistent errors from intermittent ones; a bounded interaction smoke test (scrolling, opening menus) surfaces errors that appear only after interaction.

**Skills:** `console-triage` (project), `best-practices` (addyosmani).

**References:** MDN JavaScript error reference; Chrome DevTools Issues panel.

## `network`: network and APIs

**Mission:** find broken APIs and failed, slow or heavy requests.

**Checks:**
- Failed requests: DNS, connection, CORS, blocked by the client.
- HTTP 4xx and 5xx responses, with API calls (`fetch` and XHR) highlighted as broken APIs.
- GraphQL errors returned inside `200` responses, and JSON that fails to parse.
- Slow requests (time to first byte and total time above thresholds) and large payloads (scripts, styles and images above budget).
- Text responses without compression, static assets with missing or weak caching, mixed content, redirect chains, excessive third-party requests.

**Privacy:** response bodies are not stored by default. Headers are redacted, and API errors keep only small sanitized snippets.

**Troubleshooting:** a failed `GET` is re-observed on a second page load. Requests are never replayed, so nothing that changes data is ever sent twice.

**Skills:** `network-triage` (project), `performance` (addyosmani).

**References:** MDN HTTP status codes; web.dev guidance on caching and text compression.

## `performance`: performance and stress

**Mission:** measure loading and interaction performance and, on verified targets only, behavior under load.

**Passive measurements (always):**
- Lighthouse performance on mobile and desktop presets: LCP, CLS, TBT (a lab proxy for INP), FCP and Speed Index.
- In-page Core Web Vitals with the `web-vitals` library during a scripted interaction.
- Resource breakdown, long main-thread tasks, DOM size, render-blocking resources.
- Each measurement runs three times, and the report uses the median to reduce variance.

**Load test (off by default):** only for `localhost` or a target with verified ownership ([ADR-0004](adr/0004-load-testing-only-on-verified-targets.md)). Concurrency ramps up in steps with a hard cap on connections and duration, records p50, p95 and p99 latency, throughput and error rate, and stops early when errors or latency cross a safety threshold.

**Field data (optional):** Chrome UX Report p75 values for the origin, when the user provides an API key.

**Skills:** `performance` and `core-web-vitals` (addyosmani), `web-perf` (Cloudflare), `load-testing-safety` (project).

**References:** web.dev Core Web Vitals thresholds (LCP ≤ 2.5 s, INP ≤ 200 ms, CLS ≤ 0.1 at p75); Lighthouse scoring documentation; Chrome UX Report documentation.

## `judge`: rating

**Mission:** decide how good the site is, and explain why.

**Scoring:**
- Each area gets a 0–100 score from its findings (severity and confidence weights) and metrics (for example, Core Web Vitals thresholds).
- Default weights: performance 20, visual 20, responsive 20, network 15, DOM and testability 15, console 10. They are configurable.
- An `inconclusive` area is excluded from the grade and flagged, never counted as a failure.

**Maintainability signals:** DOM size and depth, testability score, share of semantic HTML, number of third parties, console noise, script weight.

**Benchmarks:** Core Web Vitals "good" thresholds, Chrome UX Report field data for the origin when available, HTTP Archive medians for page weight and request count, and optional competitor URLs validated in quick mode for a side-by-side comparison.

**Output:** grade from A to F, area scores, benchmark comparison, the five highest-impact fixes, and a statement of what could not be checked.

**Claude:** writes the verdict, and must cite finding IDs for every claim, which keeps it grounded in the evidence.

**Skills:** `web-quality-audit` (addyosmani), `site-rating-rubric` (project).
