# Agentic Site Validator

> Multi-agent website quality validation. A lead agent coordinates specialist agents that check visual integrity, responsiveness, DOM testability, console, network and performance, and a judge agent rates the site from the full report.

🚧 **Status: early development.** This README describes the target product. Progress is tracked in the [roadmap](docs/ROADMAP.md).

## Quick start

You need [Node.js](https://nodejs.org/) 24.2 or later. Clone the repository and, in its folder, run:

```sh
npm start
```

It installs the dependencies, downloads Playwright's Chromium and WebKit (a few hundred MB, the first time only), builds the tool, starts it on your machine and opens `http://127.0.0.1:5170/`. The next starts take a few seconds. Ctrl+C stops it ([ADR-0041](docs/adr/0041-one-command-start.md)).

**On Linux,** the browsers also need system libraries, which require root. Playwright installs them on Debian and Ubuntu, after the first `npm start` or `npm ci`:

```sh
npx playwright install-deps chromium webkit
```

Ubuntu 23.10 and later also stop a downloaded Chromium from starting its sandbox. This AppArmor profile allows it for Playwright's Chromium alone, the [safer way](https://chromium.googlesource.com/chromium/src/+/main/docs/security/apparmor-userns-restrictions.md) in Chromium's documentation:

```sh
sudo cp scripts/start/chromium.apparmor /etc/apparmor.d/asv-chromium
sudo apparmor_parser -r /etc/apparmor.d/asv-chromium
```

| Option | What it does |
|---|---|
| `npm start -- --no-open` | Starts without opening the browser |
| `PORT` | Another port, instead of 5170 |
| `ASV_ALLOW_LOCAL=1` | Lets a run validate addresses on your machine and private network |
| `ASV_CLAUDE=1` | Offers [Claude](#where-claude-fits) for each run |
| `ASV_DATA_DIR`, `ASV_RETENTION_DAYS`, `ASV_QUOTA_MB` | Where reports are kept, for how many days (30) and up to what size (500) |

## What it will do

Clone the repository, run one command, open the local app, paste the address of any public website and get a report covering:

| Area | What the agent checks |
|---|---|
| Visual integrity | Broken layouts, broken images and elements, error messages visible on the page |
| Responsiveness | Galaxy S25, Galaxy S25 Ultra, iPad Air (5th gen), iPhone 17, iPhone 16 Pro Max, and 19", 24" and 32" desktop screens |
| DOM & testability | HTML structure, plus suggestions for `id`, `data-testid` and class names |
| Console | Errors and warnings, explained in plain language |
| Network | Failed APIs and requests, slow or heavy responses |
| Performance | Core Web Vitals and load metrics; load tests only on targets you own |

The report shows the total run time, every check performed, how long each agent took, the steps it ran and the final verdict.

## How the agents work

### The team

| Agent | Role |
|---|---|
| **Lead** | Profiles the page, plans the run, briefs and supervises the specialists, and consolidates their findings |
| **Visual** | Broken images, icons and fonts, visible error text, overlapping and clipped elements |
| **Responsive** | The eight device profiles: overflow, touch targets, legibility, navigation on small screens |
| **DOM** | HTML structure, semantics and accessibility, and test selector suggestions |
| **Console** | Errors, warnings, exceptions and DevTools issues, deduplicated and explained |
| **Network** | Failed and slow requests, broken APIs, GraphQL errors, compression and caching |
| **Performance** | Core Web Vitals, Lighthouse lab metrics and, on verified targets only, load tests |
| **Judge** | Scores each area, compares the site with public benchmarks and writes the verdict |

Each agent is configured by a file in [`agents/`](agents/): its role, what it receives and never receives, what it knows, how it works, how it judges severity and what it returns. All of them share [one set of rules](agents/shared.md) for safety, privacy and evidence. Details are in [docs/AGENTS.md](docs/AGENTS.md).

### How they communicate

```mermaid
flowchart LR
  you([You]) -->|URL| lead[Lead agent]
  lead -->|brief, directive| specs[Six specialist agents<br/>visual · responsive · dom<br/>console · network · performance]
  specs -->|help, result| lead
  lead -->|incidents, metrics, coverage| judge[Judge agent]
  judge -->|verdict| lead
  lead <-->|site profile, element inventory| board[(Evidence board)]
  specs <-->|observations| board
  lead -.-> log[[Event log]]
  specs -.-> log
  judge -.-> log
  log --> view[Live view and report]
```

Three rules keep the team predictable ([ADR-0008](docs/adr/0008-orchestrator-and-evidence-board.md)):

- **Instructions flow through the lead.** Agents never call each other. The lead sends each specialist a brief, and a specialist that gets stuck asks the lead for help instead of guessing.
- **Evidence is shared on the board.** Agents publish typed observations that others can use. When the visual agent finds a broken image, it looks on the board for the failed request behind it.
- **Every message is typed and logged.** The live view and the report's timeline are built from the same event log, after personal data is redacted.

| Message | From → to | Carries |
|---|---|---|
| `recon.completed` | lead → board | The site profile and the element inventory |
| `plan.created` | lead → event log | The scenarios chosen for each agent, the budgets, and why |
| `agent.brief` | lead → specialist | Objective, scenarios, techniques, expected output and budget |
| `agent.step` | specialist → event log | Each step with its status, attempt and duration |
| `board.observation` | any agent → board | A fact other agents can use, such as a failed request |
| `agent.help` | specialist → lead | A blocker, such as an overlay that cannot be dismissed |
| `lead.directive` | lead → specialist | Retry with another strategy, skip a scenario, or stop |
| `agent.result` | specialist → lead | Findings, metrics and coverage |
| `judge.verdict` | judge → lead | Scores, grade, benchmark comparison and top fixes |
| `skill.assigned`, `skill.drafted` | lead → event log | Which skills each agent received and why, and skills the lead drafted |

### A run, step by step

```mermaid
sequenceDiagram
  autonumber
  actor U as You
  participant L as Lead agent
  participant B as Evidence board
  participant S as Specialist agents
  participant J as Judge agent
  U->>L: URL or domain
  L->>L: Check that the address is public
  L->>B: Site profile and element inventory
  L->>L: Plan scenarios by risk
  par In parallel within resource limits
    L->>S: Briefs
    S->>B: Observations
    B-->>S: Observations from other agents
    S-->>L: Help requests, when blocked
    L->>S: Directives
    S-->>L: Results with coverage
  end
  L->>L: Group related findings into incidents
  L->>J: Incidents, metrics and coverage
  J-->>L: Verdict
  L-->>U: Live timeline and final report
```

1. **Check the address.** Accept a full URL or a bare domain, and refuse anything that is not a public address.
2. **Profile the page.** One visit tells the lead what kind of page it is, what technology it uses and which features it has.
3. **Plan.** The lead picks the scenarios that fit the page and ranks them by risk.
4. **Validate.** The specialists run in parallel, and each one starts as soon as a slot frees, without waiting for a slower one. `performance` runs alone at the end, so the others do not distort its measurements.
5. **Consolidate.** Findings that share a root cause become one incident, so the same defect is not counted twice.
6. **Judge.** The judge scores the incidents and metrics and writes the verdict.

### How agents adapt to each site

Agents do not run a fixed checklist ([ADR-0009](docs/adr/0009-adaptive-scenario-planning.md)). The lead builds a **site profile**, each signal with its evidence:

- **Page type:** product or product listing, article, documentation, landing page, web app or form-centric page.
- **Technology:** framework fingerprints such as Next.js, Nuxt, Angular or WordPress, and whether the page renders on the server or in the browser.
- **Features:** menus, tabs, accordions, dialogs, carousels, forms, lazy-loaded media, infinite scroll, video, a consent banner, third-party weight.

Core scenarios run on every site. The profile adds the scenarios that matter for that page, from the [scenario catalog](docs/SCENARIOS.md):

| The lead detects | The plan adds, for example |
|---|---|
| An online store | Price rendering, every carousel slide, one test ID pattern per product card, image weight |
| A news article or blog | Lazy-loaded media, third-party weight, sticky elements covering the text on phones |
| A single-page app | Errors after interactions, API health, hydration errors, elements that appear only after a click |
| A documentation site | Search suggestions, mobile navigation, links to sections that do not exist |
| A landing page | Core Web Vitals, visual and responsive checks first |
| A form-centric page | Labels, input types and test IDs for every field, without typing or submitting |

Inside its scenarios, each specialist works on its own:

```mermaid
flowchart LR
  observe[Observe] --> hypothesis[Form a hypothesis]
  hypothesis --> verify[Verify]
  verify -->|reproduces| decide[Record the finding]
  verify -->|needs scoping| followup[Add a follow-up]
  followup --> observe
  verify -->|blocked| help[Ask the lead]
  help --> directive[Retry, skip or stop]
```

- **Follow-ups.** When overflow appears on some phones only, the responsive agent scans the widths in between to find exactly where the layout breaks. When a console error follows a click, the console agent replays the click in a fresh browser context to confirm it.
- **Coverage.** Every agent reports what it ran, what it skipped and why, and which limits it reached.
- **Safe actions only.** Agents scroll, hover, press Escape, resize the window, wait, and click UI controls such as menus, tabs, accordions, carousel arrows and dialog buttons. They never submit forms, download files, click buy, pay, delete, subscribe or log-in controls, or leave the page. After the page loads, any request that could change data is aborted and reported.
- **Typing only in search.** When a field is identified as search, agents type two neutral terms, one taken from the page and one that matches nothing, to check suggestions and empty states. They never press Enter, click a suggestion or type anywhere else ([ADR-0011](docs/adr/0011-typing-in-search-fields.md)).
- **Bounded autonomy.** By default, each agent runs at most 10 scenarios, 3 follow-ups per finding and 20 interactions per scenario, within the run's time budget.

### Troubleshooting before a verdict

- **Wait for the page to be ready:** load, network idle, a stable DOM, then scrolling to trigger lazy content. Each step is recorded.
- **Reproduce before confirming.** A finding is `confirmed` only when it reproduces. Otherwise it is `likely` or `possible`.
- **Blocked is not broken.** A bot challenge, a login wall or a geographic block is reported as blocked, never as a site defect.
- **Retry with limits.** Retries use backoff with jitter, within a retry and a time budget. When the budget runs out, the agent returns `inconclusive` with the reason instead of guessing.

### Skills: what the agents know

Each agent's expertise comes from skills in the open [Agent Skills format](https://agentskills.io/specification): 32 written for this project, plus six vendored from `addyosmani/web-quality-skills`. [docs/SKILLS.md](docs/SKILLS.md) describes each one and where its knowledge comes from.

| Group | Skills |
|---|---|
| QA practice, shared | `evidence-and-reproduction`, `defect-reporting`, `exploratory-heuristics`, `systematic-troubleshooting` |
| Privacy, mandatory | `privacy-guard`, plus `privacy-signals` for the network agent |
| Lead | `qa-orchestration`, `skill-authoring` |
| Specialists | `visual-defect-detection`, `interface-guidelines`, `responsive-audit`, `testability-selectors`, `forms-audit`, `search-testing`, `console-triage`, `network-triage`, `security-headers`, `performance-diagnosis`, `load-testing-safety` |
| Judge | `site-rating-rubric` |
| When the page calls for them | `ecommerce-quality`, `i18n-quality`, `forms-audit`, `search-testing` |

**The lead manages skills.** It gives each agent the skills its definition lists and those that match the page, such as `ecommerce-quality` on a store. With Claude, it can add any catalog skill to an agent, and draft a new skill when the page has a feature no skill covers. Drafts contain general knowledge only, are validated by code, are used only in that run, and you decide whether to keep them ([ADR-0012](docs/adr/0012-lead-managed-skills.md)). Skills add knowledge, never permissions.

### QA approach

- **Risk-based:** scenarios are ranked by the impact of a defect on that type of page times its likelihood.
- **Explicit oracles:** every finding says how we know it is a problem: a standard such as WCAG 2.2 or Core Web Vitals, or an inconsistency (FEW HICCUPPS).
- **Coverage heuristics:** the product elements of the Heuristic Test Strategy Model, Nielsen's usability heuristics, boundaries and equivalence classes.
- **Reproduce, then confirm:** confidence follows the reproduction rate; intermittent findings are labeled.
- **Severity is not priority:** severity is the impact, confidence the strength of evidence, and priority the judge's order of fixing.

### Where Claude fits

Every check runs on open-source tooling such as Playwright, Lighthouse and axe-core, and planning works on rules, so the tool runs every check without an AI model. Claude is optional and off by default ([ADR-0002](docs/adr/0002-deterministic-checks-with-optional-llm.md)). When you turn it on:

- The lead diagnoses failures, can compose extra scenarios from the same safe actions, and can add or draft skills. Each scenario and draft is validated before use.
- Specialists explain root causes and suggest fixes in plain language.
- The judge writes the verdict and cites a finding ID for every claim.

Each role uses the smallest model that does its job well, to keep cost low ([ADR-0014](docs/adr/0014-model-effort-and-token-budget-per-role.md)):

| Agent | Model | Effort | Token budget per run |
|---|---|---|---|
| Lead | Claude Opus 5.5 | high to plan, medium to consolidate, low for directives | 90,000 |
| Judge | Claude Sonnet 5.5 | medium | 37,500 |
| Six specialists | Claude Haiku 5.5 | low | 22,500 each |

Claude is called only when there are findings to explain, in one batched call per agent, and a clean page costs no specialist tokens. The report shows tokens and cost per agent.

To turn it on, sign in or set a key, start the server with `ASV_CLAUDE=1`, and check **Explain the findings with Claude** when you start a run ([ADR-0040](docs/adr/0040-low-coverage-grade-and-claude-in-the-server.md)). The calls are billed to that Anthropic account:

```sh
ant auth login   # or set ANTHROPIC_API_KEY, ant CLI: https://platform.claude.com/docs/en/cli-sdks-libraries/cli/quickstart
```

Claude gets redacted findings and short page texts, never screenshots. Scores and grades are computed by code, with or without it.

## Any public website

The tool accepts any public website, with any stack and in any language ([ADR-0010](docs/adr/0010-accept-any-public-website.md)):

- **Paste a full URL or just a domain**, such as `example.com`. Internationalized domain names work. HTTPS is tried first; if it fails, HTTP is tried once and the missing HTTPS is reported.
- **Public addresses only.** Addresses in your private network, such as your router or `localhost`, are refused, and the check repeats on every redirect. To test your own development server, enable local targets explicitly.
- **Whatever the site returns is analyzed.** A 404 or 500 page is reported and still validated. An invalid certificate stops the run unless you choose to continue. A PDF, image or JSON response is reported as such.
- **Protections are respected.** CAPTCHAs, bot challenges, login walls and paywalls are reported as blocked, never bypassed. The tool always identifies itself in its user agent.
- **Certificates on Windows.** WebKit needs certificate roots that Windows installs only on demand, so the first run asks Windows to install the public ones it trusts. They stay on the machine ([ADR-0038](docs/adr/0038-public-roots-for-webkit-on-windows.md)).
- **Slow or heavy sites** get partial results with reasons when a limit is reached, instead of a failed run.
- **Stated gaps.** Content inside cross-origin iframes and closed shadow roots cannot be inspected, and the report says so.

## Privacy and the LGPD

The tool is built to comply with Brazil's data protection law (LGPD) by design ([PRIVACY.md](docs/PRIVACY.md)):

- **One purpose:** the technical quality of the page. Personal data on a page is never collected on purpose, listed or used to describe people.
- **Minimum data:** no form values, cookie values or response bodies; short redacted snippets only; screenshots masked, analysed in memory and never kept.
- **No consent on anyone's behalf:** agents reject or hide cookie banners and never accept optional cookies.
- **Local:** reports stay on your machine, with a retention limit. No telemetry.
- **Claude is opt-in:** only redacted findings and short page texts are sent, and the report says whether Claude was on.
- **Transparent:** every report has a privacy section listing what was collected, redacted and masked.

## Principles

- **Local-first and private.** Runs on your machine with no telemetry. Reports stay local, and personal data and secrets are redacted (LGPD).
- **Safe by default.** Single-page analysis, safe interactions only, resource limits that protect your computer, and load testing only on targets whose ownership is verified.
- **Engineered like a product.** Typed contracts, tests against a fixture site with known defects, and CI on every pull request.

## Documentation

| Document | Contents |
|---|---|
| [Architecture](docs/ARCHITECTURE.md) | Components, life of a run, messages, agent contract, safety and privacy |
| [Agents](docs/AGENTS.md) | What each agent checks, its scenarios, what it shares on the board and which skills it uses |
| [Scenario catalog](docs/SCENARIOS.md) | Site profile signals, scenarios per agent, priorities by page type and follow-ups |
| [Check catalog](docs/CHECKS.md) | What each agent verifies, the oracle and threshold that judge it, and the five result statuses |
| [Agent definitions](agents/) | Each agent's configuration and prompt, and the shared rules |
| [Skills and tooling](docs/SKILLS.md) | Every skill at a high level, which agent loads it, and every library, with source, license and adoption |
| [Privacy](docs/PRIVACY.md) | What a run collects and never collects, consent banners, retention and your role under the LGPD |
| [Device matrix](docs/DEVICES.md) | The eight device profiles and where each value comes from |
| [Decision records](docs/adr/) | Why the main technical decisions were made |
| [Roadmap](docs/ROADMAP.md) | Stages and acceptance criteria |

## Contributing

`main` is protected. Every change, including the maintainer's, goes through a branch and a reviewed pull request. See the [contributing guide](CONTRIBUTING.md), the [Code of Conduct](CODE_OF_CONDUCT.md) and the [security policy](SECURITY.md).

## License

[Apache License 2.0](LICENSE). Third-party skills and libraries keep their own licenses, listed in [docs/SKILLS.md](docs/SKILLS.md).
