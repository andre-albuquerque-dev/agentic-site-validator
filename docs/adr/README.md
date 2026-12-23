# Architecture decision records

Each file records one significant decision: the context, the decision and its consequences. The format follows Michael Nygard's [Documenting Architecture Decisions](https://cognitect.com/blog/2011/11/15/documenting-architecture-decisions), as described in [ADR-0001](0001-record-architecture-decisions.md).

| ADR | Decision | Status |
|---|---|---|
| [0001](0001-record-architecture-decisions.md) | Record architecture decisions | Accepted |
| [0002](0002-deterministic-checks-with-optional-llm.md) | Deterministic checks, with Claude as an optional layer | Accepted |
| [0003](0003-typescript-playwright-monorepo.md) | TypeScript, Playwright and an npm workspaces monorepo | Accepted |
| [0004](0004-load-testing-only-on-verified-targets.md) | Load testing only on verified targets | Accepted |
| [0005](0005-local-first-privacy-and-lgpd.md) | Local-first privacy, aligned with the LGPD | Accepted |
| [0006](0006-agent-skills-format-and-vendoring-policy.md) | Agent Skills format and vendoring policy | Accepted |
| [0007](0007-protected-main-and-review-flow.md) | Protected `main` and the review flow | Accepted |
| [0008](0008-orchestrator-and-evidence-board.md) | Agents coordinate through the lead and share an evidence board | Accepted |
| [0009](0009-adaptive-scenario-planning.md) | Agents plan their scenarios from the site profile | Accepted |
| [0010](0010-accept-any-public-website.md) | Accept any public website | Accepted |
| [0011](0011-typing-in-search-fields.md) | Agents may type in search fields, and never submit | Accepted |
| [0012](0012-lead-managed-skills.md) | The lead assigns skills, and can draft new ones | Accepted |
| [0013](0013-privacy-rules-for-agents.md) | Privacy rules every agent follows | Accepted |
| [0014](0014-model-effort-and-token-budget-per-role.md) | Model, effort and token budget per role | Accepted |
| [0015](0015-agent-scheduling-by-concurrency-mode.md) | Agents are scheduled by concurrency mode, not in groups | Accepted |
| [0016](0016-address-pinning-egress-proxy.md) | The browser reaches the network only through an address-pinning egress proxy | Accepted |
| [0017](0017-capacity-escalation-after-limit-failures.md) | Capacity grows by 30% after a failure caused by a limit | Accepted |
| [0018](0018-capture-once-analyze-many.md) | Capture each page state once, and let every agent analyze it | Accepted |
| [0019](0019-check-catalog-and-results-model.md) | A catalog of checks, each with an oracle and one of five statuses | Accepted |
| [0020](0020-resource-aware-admission.md) | New work starts only when the machine can take it | Accepted |
| [0021](0021-niche-knowledge-as-skills.md) | Each agent gets niche knowledge as skills of measurable signals | Accepted |
| [0022](0022-proactive-agents.md) | Agents confirm, scope and ask for help by kind | Accepted |
| [0023](0023-quality-foundations-and-measures.md) | Agents test on published quality foundations, and the report measures the result | Accepted |
| [0024](0024-second-skills-review.md) | Knowledge from marketing, operations and security sources, and one development skill per job | Accepted |
| [0025](0025-adaptive-lab-runs.md) | Lighthouse runs in its own browser through the egress proxy, one to three times per preset | Accepted |
| [0026](0026-performance-live-measurements.md) | The performance agent measures interactions, images and scrolling with what the browser reports | Accepted |
| [0027](0027-load-generator-and-gate.md) | The load test uses Node's HTTP client behind a gate the lead opens before the plan | Accepted |
| [0028](0028-claude-client-attempt-policy.md) | One Claude caller per agent, with a fixed attempt policy, an injected transport and vendored skills locked by hash | Accepted |
| [0029](0029-specialists-explain-findings.md) | Specialists explain their findings in one batched call, after the code has decided | Accepted |
| [0030](0030-lead-reviews-plan-with-claude.md) | The lead reviews the plan with Claude once, and code checks every change it suggests | Accepted |
| [0031](0031-agent-loop-tools-and-journeys.md) | Claude calls tools in a short loop: skills load on demand, and the lead's journeys run through the safe executor | Accepted |
| [0032](0032-evaluations.md) | Evaluations measure the draft policy offline and compare explanation models on demand | Accepted |
| [0033](0033-judge-scores-by-code.md) | The judge scores and grades by code; Claude may only rewrite the verdict's text, and every sentence must cite the report | Accepted |
| [0034](0034-local-server-api.md) | The local server runs one validation at a time, streams it over SSE, accepts only its own names and pages, and keeps reports 30 days | Accepted |
| [0035](0035-ui-and-html-export.md) | The UI is three React screens on one locked design, and the HTML export renders the report page's own components | Accepted |
| [0036](0036-ui-e2e-and-self-validation.md) | The UI is tested end to end in Chromium, the tool validates its own report page, and no screenshot is ever kept | Accepted |
| [0037](0037-real-site-audit-and-rubric-per-check.md) | A real site audits the tool; the rubric takes points once per failed check, never for review, and the report shows the arithmetic | Accepted |
| [0038](0038-public-roots-for-webkit-on-windows.md) | On Windows, the tool has the system install the public certificate roots that WebKit needs | Accepted |
| [0039](0039-engine-security-review.md) | The engine's security review before v1.0.0: hostile answers cannot stop the process, Chromium runs in its sandbox, and WebSockets obey the network guard | Accepted |
| [0040](0040-low-coverage-grade-and-claude-in-the-server.md) | Low coverage caps the grade, and the server offers Claude when it is started with it | Accepted |
| [0041](0041-one-command-start.md) | `npm start` installs, downloads the browsers, builds, starts the server and opens the page, and CI proves it on three systems | Accepted |
| [0042](0042-every-failure-lowers-the-grade.md) | Every failure, of any severity, lowers one technical grade, and a page cannot break its own measurement | Accepted |
| [0043](0043-design-grade-and-review.md) | The design has a grade of its own: 22 criteria measured on every run, and a review by Claude when asked | Accepted |
| [0044](0044-a-report-for-the-owner-of-the-site.md) | The report and the start page speak to the owner of the site, in words, in Portuguese and in English | Accepted |
| [0045](0045-brand-and-pdf.md) | The tool has a brand (three colors, a logo, a color per grade and its author's name) and medals, and the report downloads as PDF or HTML | Accepted |
| [0046](0046-test-basis-by-page-type.md) | Every agent knows what the page is for and which test techniques it applies, without that ever changing a result | Accepted |
| [0047](0047-faster-runs-on-the-same-measurements.md) | A second attempt keeps the measurements the first one finished, and a load gives its turn to the next once its page settled | Accepted |
| [0048](0048-design-scales-from-popular-sites.md) | The design scales are set on 200 popular Brazilian sites, corrected with people's ratings, and count the room ads take | Accepted |
| [0049](0049-proprietary-license-and-public-repository.md) | The source is public to read, every right stays with the author, and third-party parts keep their licenses | Accepted |
