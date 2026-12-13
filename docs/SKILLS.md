# Skills and tooling research

This document records which Agent Skills and open-source tools the agents use, where they come from, under which license, and the evidence of adoption that justified each choice. It is the source of truth for third-party provenance.

Research snapshot: **2026-12-13**. Star counts and commits below were read from the GitHub API on that date.

## Selection criteria

A skill or tool is accepted only if it:

1. Is published in a public repository with an **OSI-approved license compatible with Apache-2.0**, either for the whole repository or for the specific skill folder.
2. Shows **real adoption**: an official vendor source or a widely used repository.
3. Is **maintained**: recent activity, not archived.
4. **Fits a specific agent's job.** Nothing is added "just in case".
5. Is **safe**: no network calls, telemetry or behavior that could harm the user's machine or a third-party site.

Vendored skills are pinned to a commit SHA when they are copied into `skills/`, and their upstream `LICENSE` and `NOTICE` files travel with them.

## The format: Agent Skills

| Item | Detail |
|---|---|
| Specification | [agentskills.io/specification](https://agentskills.io/specification), source in [agentskills/agentskills](https://github.com/agentskills/agentskills) (Apache-2.0, ★28.1k, commit `83021e2be457`) |
| Structure | A folder with a `SKILL.md` (YAML frontmatter with `name` and `description`, then Markdown instructions), plus optional `scripts/`, `references/` and `assets/` |
| Why it matters here | Progressive disclosure: an agent's prompt carries only each skill's name and description, loads the full `SKILL.md` when the skill applies, and loads reference files only on demand. This keeps prompts small and cacheable, which reduces token usage |

## Vendored skills

| Skill | Source | License | Adoption | Used by | Why |
|---|---|---|---|---|---|
| `web-design-guidelines` | [vercel-labs/agent-skills](https://github.com/vercel-labs/agent-skills/tree/main/skills/web-design-guidelines) @ `18e8440f8e9e` | MIT | ★35.9k, official Vercel collection | `visual`, `responsive`, report UI | UI, UX and accessibility rules pinned to an upstream commit with a checksum |
| `accessibility` | [addyosmani/web-quality-skills](https://github.com/addyosmani/web-quality-skills/tree/main/skills/accessibility) @ `afa8da942115` | MIT | ★3.3k, maintained by Addy Osmani | `visual`, `dom` | Evidence-led WCAG 2.2 audit workflow |
| `performance` | same repository | MIT | same | `performance`, `network` | Loading performance and resource budgets |
| `core-web-vitals` | same repository | MIT | same | `performance` | LCP, INP and CLS with field and lab evidence |
| `best-practices` | same repository | MIT | same | `console` | Security, compatibility and code-quality checks |
| `web-quality-audit` | same repository | MIT | same | `lead`, `judge` | Coverage checklist for a complete quality audit |
| `web-perf` | [cloudflare/skills](https://github.com/cloudflare/skills/tree/main/skills/web-perf) @ `a1a43d22585a` | Apache-2.0 | ★3.7k, official Cloudflare collection | `performance` | Core Web Vitals and render-blocking diagnosis; tells the agent to prefer retrieved numbers over memory |
| `playwright` | [openai/skills](https://github.com/openai/skills/tree/main/skills/.curated/playwright) @ `49f948faa925` | Apache-2.0 (per skill, with `NOTICE`) | ★29.6k, official OpenAI collection | `dom` | Real-browser automation patterns |
| `frontend-design` | [anthropics/skills](https://github.com/anthropics/skills/tree/main/skills/frontend-design) @ `c82f95bc9d46` | Apache-2.0 (per skill) | ★207.7k, official Anthropic collection | Report UI (development time) | Distinctive, intentional visual design for the report |
| `skill-creator` | same repository | Apache-2.0 (per skill) | same | Development time | Authoring and evaluating the project's own skills |

`anthropics/skills` and `openai/skills` have no repository-wide license. Each skill folder carries its own `LICENSE.txt`, and only Apache-2.0 skills are used. The document skills in `anthropics/skills` (`docx`, `pdf`, `pptx`, `xlsx`) are source-available rather than open source, and are not used.

## Project-authored skills

These cover knowledge no adopted skill provides. Each one cites its references inside `SKILL.md`.

| Skill | Agent | Grounded in |
|---|---|---|
| `qa-orchestration` | `lead` | Orchestrator-worker multi-agent pattern, risk-based test planning |
| `visual-defect-detection` | `visual` | WCAG 2.2, MDN image and font loading APIs |
| `responsive-audit` | `responsive` | WCAG 2.2 SC 1.4.4, 1.4.10 and 2.5.8, MDN viewport meta tag |
| `testability-selectors` | `dom` | Playwright locator best practices, Testing Library query priority, WAI-ARIA Authoring Practices |
| `console-triage` | `console` | MDN JavaScript error reference, Chrome DevTools Issues |
| `network-triage` | `network` | MDN HTTP semantics, web.dev caching and compression guidance |
| `load-testing-safety` | `performance` | Ownership verification, ramp-up and safety stops ([ADR-0004](adr/0004-load-testing-only-on-verified-targets.md)) |
| `site-rating-rubric` | `judge` | Core Web Vitals thresholds, Chrome UX Report, HTTP Archive |

## Tools and libraries

| Tool | Repository | License | Adoption | Role |
|---|---|---|---|---|
| Playwright | [microsoft/playwright](https://github.com/microsoft/playwright) | Apache-2.0 | ★102.4k | Browser automation, device emulation (WebKit and Chromium) |
| Lighthouse | [GoogleChrome/lighthouse](https://github.com/GoogleChrome/lighthouse) | Apache-2.0 | ★31.4k | Performance, best-practices and accessibility audits |
| axe-core | [dequelabs/axe-core](https://github.com/dequelabs/axe-core) | MPL-2.0 (unmodified dependency) | ★8.0k | Accessibility rules engine |
| web-vitals | [GoogleChrome/web-vitals](https://github.com/GoogleChrome/web-vitals) | Apache-2.0 | ★8.7k | In-page LCP, INP and CLS |
| autocannon | [mcollina/autocannon](https://github.com/mcollina/autocannon) | MIT | ★8.6k | Gated HTTP load testing |
| pixelmatch | [mapbox/pixelmatch](https://github.com/mapbox/pixelmatch) | ISC | ★7.0k | Screenshot comparison for animation checks |
| Anthropic TypeScript SDK | [anthropics/anthropic-sdk-typescript](https://github.com/anthropics/anthropic-sdk-typescript) | Apache-2.0 | ★2.2k, official SDK | Optional Claude integration |
| Fastify | [fastify/fastify](https://github.com/fastify/fastify) | MIT | ★37.5k | Local server |
| Vite | [vitejs/vite](https://github.com/vitejs/vite) | MIT | ★84.5k | UI build |
| Zod | [colinhacks/zod](https://github.com/colinhacks/zod) | MIT | ★44.6k | Schemas for briefs, results and reports |
| Pino | [pinojs/pino](https://github.com/pinojs/pino) | MIT | ★18.3k | Structured logs, with redaction |
| Vitest | [vitest-dev/vitest](https://github.com/vitest-dev/vitest) | MIT | ★17.7k | Unit and golden tests |

**Reference integrations, evaluated but not bundled:** [Chrome DevTools MCP](https://github.com/ChromeDevTools/chrome-devtools-mcp) (Apache-2.0, ★63.6k) and [Playwright MCP](https://github.com/microsoft/playwright-mcp) (Apache-2.0, ★41.0k). Both expose browsers to agents through MCP. This project calls Playwright and the DevTools Protocol directly, through a small set of typed and gated tools, which keeps the security boundary and resource use under its control. MCP support can be added later as an optional integration.

## Evaluated and rejected

| Candidate | Reason |
|---|---|
| k6 ([grafana/k6](https://github.com/grafana/k6), ★32.5k) | AGPL-3.0, not accepted in the shipped app; it is also a separate Go binary. autocannon covers the need. |
| `garrytan/gstack` `qa` and `design-review` skills (MIT, ★143.9k) | Tied to that toolkit's own preamble and tools, and designed to edit code and fix bugs. This project only observes and reports. |
| `anthropics/skills` `webapp-testing` (Apache-2.0) | Built around Python scripts for local apps; the OpenAI `playwright` skill fits a TypeScript project better. |
| Community QA skills found by search (for example `test-engineer-skill`, `qa-e2e-tester`) | Fewer than 20 stars: no adoption evidence. |
| Skills without a license | Not usable, whatever their popularity. |
