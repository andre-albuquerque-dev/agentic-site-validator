# Skills and tooling

Skills are the agents' expertise: what to look for, how to judge it and how to report it. This document describes every skill at a high level, which agent uses it, where its knowledge comes from, and the open-source tools behind the checks. It is the source of truth for third-party provenance.

Research snapshot: **2026-12-13**, reviewed on **2026-12-16** ([ADR-0024](adr/0024-second-skills-review.md)). Star counts, install counts and commits were read on those dates.

## How skills work

- **Format.** Each skill is a folder with a `SKILL.md` in the open [Agent Skills format](https://agentskills.io/specification): YAML frontmatter with a name and a description that says what the skill does and when to use it, then instructions in Markdown.
- **Loaded only with Claude.** Skills shape how agents reason when Claude is on. An agent's prompt carries only the names and descriptions of its skills; it loads a full skill when the description matches what it is doing. Without Claude, no skill is loaded: the deterministic checks implement the same rules, and each project skill is the reference for its checks.
- **Knowledge, never permissions.** A skill cannot grant tools, relax the safety rules, raise budgets or turn off redaction. Those are enforced in code ([ADR-0006](adr/0006-agent-skills-format-and-vendoring-policy.md)).
- **Assigned by the lead.** Each [agent definition](../agents/) lists the skills it always loads and the skills it loads when the site profile matches a condition. With Claude, the lead may add catalog skills and draft new ones ([ADR-0012](adr/0012-lead-managed-skills.md)).

### Three ways third-party knowledge enters

| Mode | What it means | Examples |
|---|---|---|
| **Loaded as-is** | Copied unchanged at a pinned commit, with its license, into `skills/`, locked by hash in `skills/skills-lock.json` ([ADR-0028](adr/0028-claude-client-attempt-policy.md)), and loaded by agents | The six `addyosmani/web-quality-skills` |
| **Adapted** | Ideas and rules rewritten into a project skill, with attribution in its References. The upstream text is not shipped | Vercel's Web Interface Guidelines in `interface-guidelines` |
| **Development time** | Used by contributors working with Claude Code on this repository, never loaded by the tool's agents | `hallmark`, `skill-creator`, `web-design-guidelines` |

## Skills at a glance

### Shared QA and privacy

| Skill | What it gives agents | Used by |
|---|---|---|
| [`privacy-guard`](../skills/privacy-guard/SKILL.md) | The LGPD rules in practice: what to keep and never keep, describing elements instead of people, exposures as findings, consent banners per the ANPD guide | Every agent, always |
| [`evidence-and-reproduction`](../skills/evidence-and-reproduction/SKILL.md) | The evidence each finding needs, reproduction rates mapped to confidence, minimizing and isolating defects | Every specialist |
| [`defect-reporting`](../skills/defect-reporting/SKILL.md) | The anatomy of a finding, a severity scale with examples, severity versus confidence versus priority | Every agent |
| [`exploratory-heuristics`](../skills/exploratory-heuristics/SKILL.md) | Product elements to cover, consistency oracles, usability heuristics, test design techniques and short charters | Lead and specialists |

### Quality foundations

What a professional tester and a quality engineer bring to every evaluation: the test discipline, the quality model and its measures, and the Brazilian norms. How they shape the report is in [QUALITY-MODEL.md](QUALITY-MODEL.md).

| Skill | What it gives agents | Used by |
|---|---|---|
| [`test-fundamentals`](../skills/test-fundamentals/SKILL.md) | The ISTQB Foundation Level v4.0.1 as working rules: the seven principles, error, defect and failure, the techniques each agent applies, risk as likelihood × impact, coverage with its denominator, exit criteria and reports | Every agent |
| [`quality-model`](../skills/quality-model/SKILL.md) | The nine characteristics of ISO/IEC 25010:2023 with the signals a run observes and the agents that own them, what changed from the 2011 edition, what a run cannot assess, and quality in use per ISO/IEC 25019:2023 | Lead and judge |
| [`quality-measurement`](../skills/quality-measurement/SKILL.md) | Measures as ISO/IEC 25023 defines them, scale types, goal-question-metric, the ISO/IEC 25040:2024 evaluation process mapped to a run, the report's measures and rating rules, lab versus field numbers | Lead, judge and `performance` |
| [`brazilian-conformance`](../skills/brazilian-conformance/SKILL.md) | ABNT NBR 17225:2025 and its two conformance levels over WCAG 2.2, the Inclusion Law's article 63 and its accessibility symbol, and eMAG on government sites | Lead, judge, `dom` and `visual`, on pages in Portuguese |
| [`passive-security-review`](../skills/passive-security-review/SKILL.md) | The OWASP Top 10:2025 categories with the signals a passive run can observe, the ones it cannot assess, and how to report each without probing | `network` |

### Lead

| Skill | What it gives the lead |
|---|---|
| [`qa-orchestration`](../skills/qa-orchestration/SKILL.md) | Risk-based planning with recorded reasons, briefs that state outcomes, scheduling, consolidation into incidents and coverage accounting |
| [`systematic-troubleshooting`](../skills/systematic-troubleshooting/SKILL.md) | Failure classes, ranked hypotheses, one change per retry, backward tracing and when to stop. Also used by `console`, `network` and `performance` |
| [`skill-authoring`](../skills/skill-authoring/SKILL.md) | When a new skill is justified and how to draft one that passes validation |

### Specialists

| Skill | Agent | What it covers |
|---|---|---|
| [`visual-defect-detection`](../skills/visual-defect-detection/SKILL.md) | `visual` | Broken media, rendering bugs, mojibake, error text in three languages, layout defects, contrast |
| [`interface-guidelines`](../skills/interface-guidelines/SKILL.md) | `visual`, `responsive` | Interface rules observable on a rendered page |
| [`ui-design-review`](../skills/ui-design-review/SKILL.md) | `visual`, `designer` | The four facets people judge a site by, then the signals behind them: hierarchy, typography, non-text contrast, links told by color alone, focus indicators, alignment, image distortion, dark mode and forced colors, each with a signal and an oracle |
| [`ux-heuristics`](../skills/ux-heuristics/SKILL.md) | `visual` | Nielsen's heuristics as page evidence, response-time limits, Jakob's, Fitts's and Hick's laws, loading, empty and error states, deceptive patterns; always `review` |
| [`css-rendering-failures`](../skills/css-rendering-failures/SKILL.md) | `visual`, `responsive` | The CSS causes behind layout defects, with the computed-style signal and the fix for each |
| [`responsive-audit`](../skills/responsive-audit/SKILL.md) | `responsive` | Per-device checks, the width scan and false positives |
| [`mobile-browser-quirks`](../skills/mobile-browser-quirks/SKILL.md) | `responsive` | iOS input zoom, zoom blocking, toolbars and viewport units, safe areas, hover-only menus, orientation locks, text spacing, and what emulation cannot show |
| [`testability-selectors`](../skills/testability-selectors/SKILL.md) | `dom` | Locator ranking, resilience tests and attribute suggestions |
| [`semantic-html-aria`](../skills/semantic-html-aria/SKILL.md) | `dom` | How accessible names are computed, label in name, ARIA misuses, the ARIA Authoring Practices patterns a run can verify, landmarks, headings, lists and tables |
| [`forms-audit`](../skills/forms-audit/SKILL.md) | `dom`, when the page has forms | Labels, types, `autocomplete`, required fields and secure actions, without typing |
| [`search-visibility`](../skills/search-visibility/SKILL.md) | `dom` | What search engines, AI assistants and link previews read from one page: title, canonical, robots directives, `hreflang`, structured data, the AI crawler tokens of `robots.txt` by purpose, content that exists only after scripts run, and Open Graph previews |
| [`search-testing`](../skills/search-testing/SKILL.md) | `visual`, `dom`, `network`, when the page has search | Suggestions, empty states, the combobox pattern and requests per keystroke |
| [`console-triage`](../skills/console-triage/SKILL.md) | `console` | What console entries mean, how to confirm and explain them |
| [`framework-runtime-errors`](../skills/framework-runtime-errors/SKILL.md) | `console`, when the profile names a framework or jQuery | Minified React codes, hydration mismatches in React, Next.js, Vue, Nuxt, Angular and Svelte, chunks lost in a deploy, development builds in production, jQuery load order and Migrate |
| [`network-triage`](../skills/network-triage/SKILL.md) | `network` | Failure classes, what is not a failure, API health, weight and speed |
| [`http-delivery`](../skills/http-delivery/SKILL.md) | `network` | Cache policies under RFC 9111, cache hits at CDNs, compression, redirect codes and hops, the protocol a run can see, CDN and firewall fingerprints, problem details and GraphQL over HTTP |
| [`security-headers`](../skills/security-headers/SKILL.md) | `network` | OWASP header recommendations, disclosure headers and cookie flags |
| [`privacy-signals`](../skills/privacy-signals/SKILL.md) | `network` | Cookies and third parties before and after a consent choice, compared with the ANPD guide |
| [`performance-diagnosis`](../skills/performance-diagnosis/SKILL.md) | `performance` | Thresholds, lab versus field, LCP subparts, INP phases and layout shifts |
| [`lab-measurement-method`](../skills/lab-measurement-method/SKILL.md) | `performance` | The Lighthouse score and its weights, the throttling presets, CPU calibration by `benchmarkIndex`, cold loads, variance, web-vitals in a scripted page, and what lab data cannot claim |
| [`load-testing-safety`](../skills/load-testing-safety/SKILL.md) | `performance`, on verified targets only | Preconditions, limits and the safety stop |

### Judge and conditional

| Skill | Agent | What it covers |
|---|---|---|
| [`site-rating-rubric`](../skills/site-rating-rubric/SKILL.md) | `judge` | The technical and the design grade, the share each failure and each criterion takes, grade bands, what holds a grade back, benchmarks and the verdict |
| [`results-communication`](../skills/results-communication/SKILL.md) | `judge`, `designer` | The answer first, plain language as ISO 24495-1 defines it, numbers with units and denominators, fixes ranked by the points they give back with who usually makes them, and the same facts read by the owner, by design and by engineering |
| [`ecommerce-quality`](../skills/ecommerce-quality/SKILL.md) | `visual`, `dom`, on product pages | Price formats, discounts, installments, structured data and product cards; for stores selling in Brazil, the price display, seller identification and withdrawal rules of consumer law |
| [`conversion-blockers`](../skills/conversion-blockers/SKILL.md) | `visual`, on store and landing pages | The primary action outside the first screen of a device, overlays at load, competing primary actions, labels that do not say what happens and messages with no next step; always `review` |
| [`nextjs-signals`](../skills/nextjs-signals/SKILL.md) | `network`, `performance`, on Next.js sites | Page data weight, RSC requests, `next/image` widths and lazy loading, `x-nextjs-cache`, version skew between deploys |
| [`wordpress-signals`](../skills/wordpress-signals/SKILL.md) | `network`, `performance`, on WordPress sites | Version disclosure, weight per plugin and theme, jQuery Migrate, REST API discovery, `admin-ajax` calls and the LiteSpeed cache header, observed passively |
| [`i18n-quality`](../skills/i18n-quality/SKILL.md) | `visual`, `responsive`, `dom`, on pages not in English | Language, encoding, locale formats, text expansion and right-to-left |

## Which agent loads what

✓ always loaded · ◐ loaded when the site profile matches · V vendored skill

| Skill | lead | visual | responsive | dom | console | network | performance | judge | designer |
|---|---|---|---|---|---|---|---|---|---|
| `privacy-guard` | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| `evidence-and-reproduction` | | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | | |
| `defect-reporting` | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | |
| `exploratory-heuristics` | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | | |
| `test-fundamentals` | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | |
| `quality-model` | ✓ | | | | | | | ✓ | |
| `quality-measurement` | ✓ | | | | | | ✓ | ✓ | |
| `brazilian-conformance` | ◐ | ◐ | | ◐ | | | | ◐ | |
| `passive-security-review` | | | | | | ✓ | | | |
| `qa-orchestration`, `skill-authoring` | ✓ | | | | | | | | |
| `systematic-troubleshooting` | ✓ | | | | ✓ | ✓ | ✓ | | |
| `visual-defect-detection` | | ✓ | | | | | | | |
| `interface-guidelines` | | ✓ | ✓ | | | | | | |
| `ui-design-review` | | ✓ | | | | | | | ✓ |
| `ux-heuristics` | | ✓ | | | | | | | |
| `css-rendering-failures` | | ✓ | ✓ | | | | | | |
| `responsive-audit`, `mobile-browser-quirks` | | | ✓ | | | | | | |
| `testability-selectors`, `semantic-html-aria`, `search-visibility` | | | | ✓ | | | | | |
| `forms-audit` | | | | ◐ | | | | | |
| `search-testing` | | ◐ | | ◐ | | ◐ | | | |
| `console-triage` | | | | | ✓ | | | | |
| `framework-runtime-errors` | | | | | ◐ | | | | |
| `network-triage`, `http-delivery`, `security-headers`, `privacy-signals` | | | | | | ✓ | | | |
| `performance-diagnosis`, `lab-measurement-method` | | | | | | | ✓ | | |
| `load-testing-safety` | | | | | | | ◐ | | |
| `site-rating-rubric` | | | | | | | | ✓ | |
| `results-communication` | | | | | | | | ✓ | ✓ |
| `ecommerce-quality` | | ◐ | | ◐ | | | | | |
| `conversion-blockers` | | ◐ | | | | | | | |
| `i18n-quality` | | ◐ | ◐ | ◐ | | | | | |
| `nextjs-signals`, `wordpress-signals` | | | | | | ◐ | ◐ | | |
| `accessibility` V | | ✓ | ✓ | ✓ | | | | | |
| `seo` V | | | | ✓ | | | | | |
| `best-practices` V | | | | | ✓ | ✓ | | | |
| `performance` V | | | | | | ✓ | ✓ | | |
| `core-web-vitals` V | | | | | | | ✓ | | |
| `web-quality-audit` V | ✓ | | | | | | | ✓ | |

The conditions used today are `feature:forms`, `feature:search`, `page-type:store`, `page-type:landing`, `language:pt`, `language:not-en`, `target:verified`, and `tech:<id>` for the front-end frameworks, jQuery, Next.js and WordPress. A skill listed under several conditions of one agent loads once, when any of them is met ([ADR-0021](adr/0021-niche-knowledge-as-skills.md)). The vocabulary is the one reconnaissance can conclude, defined in [conditions.ts](../packages/engine/src/profile/conditions.ts):

| Condition | Met when |
|---|---|
| `page-type:<type>` | The page type is `<type>`: `store`, `article`, `app`, `docs`, `landing`, `form`, `error` or `unknown` |
| `feature:<name>` | The profile lists the feature, such as `search`, `carousels` or `consent-banner` |
| `rendering:<mode>` | The page is rendered on the `server` or the `client` |
| `tech:<id>` | A detected technology has that id, such as `nextjs`, `wordpress` or `shopify` |
| `language:<code>` | The declared language or the language the text reads as is `<code>`, such as `pt` |
| `language:not-<code>` | The declared or the read language is another one, as in `language:not-en` |
| `target:verified` | The user verified ownership of the target ([ADR-0004](adr/0004-load-testing-only-on-verified-targets.md)) |

The docs check refuses a condition outside this vocabulary, since no profile could meet it and its skills would never load.

## Selection criteria

A third-party skill or tool is accepted only if it:

1. Is published with an **OSI-approved license compatible with Apache-2.0**, for the repository or the specific skill folder.
2. Shows **real adoption**: an official vendor source or a widely used repository.
3. Is **maintained**: recent activity, not archived.
4. **Fits a specific agent's job.** Nothing is added "just in case".
5. Is **safe**: no network calls, telemetry or behavior that could harm the user's machine or a third-party site.

## Loaded as-is

| Skill | Source | License | Adoption | Used by |
|---|---|---|---|---|
| `accessibility` | [addyosmani/web-quality-skills](https://github.com/addyosmani/web-quality-skills/tree/afa8da942115/skills/accessibility) @ `afa8da942115` | MIT | ★3.3k; 81k installs | `visual`, `responsive`, `dom` |
| `seo` | same repository | MIT | 63k installs | `dom` |
| `performance` | same repository | MIT | 49k installs | `network`, `performance` |
| `core-web-vitals` | same repository | MIT | 40k installs | `performance` |
| `best-practices` | same repository | MIT | 35k installs | `console`, `network` |
| `web-quality-audit` | same repository | MIT | 44k installs | `lead`, `judge` |

Install counts are from [skills.sh](https://www.skills.sh/). These skills are written for site owners improving their own code; our agents use them to diagnose and recommend, never to edit anything. `web-quality-audit` ships scripts, which are kept for license completeness and never executed. Where these skills name tools (Chrome DevTools MCP, the Lighthouse CLI, axe), our agents read that as background: the engine runs its own pinned tools and grants none.

They were reviewed in full before vendoring: no instruction to send data anywhere, run code on the user's machine or act on a third-party site. `npm run check:skills-lock` fails CI when a copy changes; to update one, review the upstream diff, copy the folder, then run `node scripts/skills/check.ts --write`. One upstream link in `best-practices` points at a missing anchor; it stays, reported as a warning.

## Adapted

| Source | License | Pinned commit | Adapted into |
|---|---|---|---|
| [Web Interface Guidelines](https://github.com/vercel-labs/web-interface-guidelines) (Vercel), ★1.4k | MIT | `434b7f913646` | `interface-guidelines`: only the rules observable on a rendered page |
| [systematic-debugging](https://github.com/obra/superpowers/tree/522986dabe61efd8bee711a6ffe30df679cf6195/skills/systematic-debugging) (obra/superpowers), ★337k; 375k installs | MIT | `522986dabe61` | `systematic-troubleshooting` |
| [verification-before-completion](https://github.com/obra/superpowers/tree/522986dabe61efd8bee711a6ffe30df679cf6195/skills/verification-before-completion), same repository; 315k installs | MIT | `522986dabe61` | `evidence-and-reproduction` |
| [writing-skills](https://github.com/obra/superpowers/tree/522986dabe61efd8bee711a6ffe30df679cf6195/skills/writing-skills), same repository; 265k installs | MIT | `522986dabe61` | `skill-authoring` |
| [diagnosing-bugs](https://github.com/mattpocock/skills/tree/dc4eb4d7e5e8c7a6720fb10d7823984ad11b49bf/skills/engineering/diagnosing-bugs) (mattpocock/skills), ★346k; 1.04M installs | MIT | `dc4eb4d7e5e8` | `systematic-troubleshooting`, `evidence-and-reproduction` |
| [skill-creator](https://github.com/anthropics/skills/tree/c82f95bc9d46711013adb11f692bcd915f559ce0/skills/skill-creator) (anthropics/skills), ★208k; 461k installs | Apache-2.0 | `c82f95bc9d46` | `skill-authoring` |
| [Playwright test planner and healer agents](https://github.com/microsoft/playwright/tree/dcbcc870499b8c4f05da35d9a52cc9c930cc5b7a/packages/playwright/src/agents), ★102k | Apache-2.0 | `dcbcc870499b` | `qa-orchestration`, `systematic-troubleshooting` |
| [debug-optimize-lcp](https://github.com/ChromeDevTools/chrome-devtools-mcp/tree/09ccf1c00bcbe3fa8d4d89fd1313c6cca69bc0e9/skills/debug-optimize-lcp) (Chrome DevTools MCP), ★63.6k | Apache-2.0 at the pinned commit; BSD-3-Clause since 2026-12-14 | `09ccf1c00bcb` | `performance-diagnosis` |
| [web-perf](https://github.com/cloudflare/skills/tree/a1a43d22585a/skills/web-perf) (Cloudflare), ★3.7k; 155k installs | Apache-2.0 | `a1a43d22585a` | `performance-diagnosis` |
| [Secure Headers Project data](https://github.com/OWASP/secure-headers-project/tree/3d1eecd0658159f73716afdbf346c86f4214cbcc/ci) (OWASP) | Apache-2.0 | `3d1eecd06581` | `security-headers` |
| [seo-audit, ai-seo and schema](https://github.com/coreyhaines31/marketingskills/tree/913b9028f339/skills) (coreyhaines31/marketingskills), ★66.7k | MIT | `913b9028f339` | `search-visibility` |
| [cro and popups](https://github.com/coreyhaines31/marketingskills/tree/913b9028f339/skills), same repository | MIT | `913b9028f339` | `conversion-blockers` |
| [status-report](https://github.com/anthropics/knowledge-work-plugins/tree/f25a35d97b8f/operations/skills/status-report) and [ux-copy](https://github.com/anthropics/knowledge-work-plugins/tree/f25a35d97b8f/design/skills/ux-copy) (anthropics/knowledge-work-plugins), ★38.3k | Apache-2.0 | `f25a35d97b8f` | `results-communication`, `conversion-blockers` |
| [security-audit](https://github.com/cloudflare/security-audit-skill/tree/0f8d276b99c3) (Cloudflare), ★88.2k | MIT | `0f8d276b99c3` | `passive-security-review`: the evidence bar |

These are adapted rather than loaded because they are written for a different setting: source code (Vercel), a developer's own bugs (superpowers, mattpocock), or specific tools (Chrome DevTools MCP, Cloudflare's skill, Playwright's agents). The marketing skills help owners create and optimize their pages, the knowledge-work plugins serve a team's own documents, and Cloudflare's `security-audit` reviews source code: only their rules for judging what a page shows were kept.

### Methods and references cited

| Reference | Used in |
|---|---|
| [Heuristic Test Strategy Model](https://developsense.com/htsm) v6.0, James Bach. Cited by name; no text copied, since it carries no license | `exploratory-heuristics` |
| [FEW HICCUPPS](https://developsense.com/blog/2012/07/few-hiccupps), Michael Bolton | `exploratory-heuristics`, `defect-reporting` |
| [10 Usability Heuristics](https://www.nngroup.com/articles/ten-usability-heuristics/), Jakob Nielsen | `exploratory-heuristics`, `interface-guidelines`, `ux-heuristics` |
| [ISO/IEC 25010:2023](https://www.iso.org/standard/78176.html) | `defect-reporting`, `site-rating-rubric`, `quality-model` |
| [ISTQB CTFL Syllabus v4.0.1](https://www.istqb.org/wp-content/uploads/2024/11/ISTQB_CTFL_Syllabus_v4.0.1.pdf) (2024), offered in Brazil by BSTQB; ISO/IEC/IEEE 29119-3:2021 for test reports; Ståle Amland, "Risk-based testing", *Journal of Systems and Software* 53(3), 2000 | `test-fundamentals` |
| [ISO/IEC 25019:2023](https://www.iso.org/standard/78177.html), quality in use; [ISO/IEC 25023:2016](https://www.iso.org/standard/35747.html), measures; [ISO/IEC 25040:2024](https://www.iso.org/standard/83467.html), the evaluation process | `quality-model`, `quality-measurement` |
| Basili, Caldiera and Rombach, "The Goal Question Metric Approach" (1994); Fenton and Bieman, *Software Metrics*, 3rd edition (2014); S. S. Stevens, "On the Theory of Scales of Measurement" (1946) | `quality-measurement` |
| ABNT NBR 17225:2025; [Lei 13.146/2015](https://www.planalto.gov.br/ccivil_03/_ato2015-2018/2015/lei/l13146.htm), article 63; [eMAG](https://www.gov.br/governodigital/pt-br/legislacao/acessibilidade); the [authorized Brazilian Portuguese translation of WCAG 2.2](https://www.w3.org/Translations/WCAG22-pt-BR/) | `brazilian-conformance` |
| [OWASP Top 10:2025](https://owasp.org/Top10/2025/) and [ASVS 5.0.0](https://owasp.org/www-project-application-security-verification-standard/) | `passive-security-review` |
| [LGPD](https://www.planalto.gov.br/ccivil_03/_ato2015-2018/2018/lei/l13709.htm) and the [ANPD cookie guide](https://www.gov.br/anpd/pt-br/documentos-e-publicacoes/guia-orientativo-cookies-e-protecao-de-dados-pessoais.pdf) | `privacy-guard`, `privacy-signals` |
| Brazilian consumer law: [Lei 10.962/2004](https://www.planalto.gov.br/ccivil_03/_ato2004-2006/2004/lei/l10.962.htm), [Decreto 7.962/2013](https://www.planalto.gov.br/ccivil_03/_ato2011-2014/2013/decreto/d7962.htm) and the [CDC](https://www.planalto.gov.br/ccivil_03/leis/l8078compilado.htm) | `ecommerce-quality` |
| WCAG 2.2, WAI-ARIA APG, WHATWG HTML, MDN, web.dev, Playwright and Testing Library documentation | The specialist skills |
| [Laws of UX](https://lawsofux.com/), Jon Yablonski, and [deceptive patterns](https://www.deceptive.design/types), Harry Brignull | `ux-heuristics` |
| IETF RFCs 8246, 9110, 9111, 9211 and 9457; CDN documentation (Cloudflare, CloudFront, Fastly, Vercel, Netlify, Azure, Google Cloud) | `http-delivery` |
| Lighthouse documentation and source, and the [web-vitals](https://github.com/GoogleChrome/web-vitals) library | `lab-measurement-method` |
| Framework documentation and source code: React, Next.js, Vue, Nuxt, Angular, Svelte, jQuery Migrate and WordPress | `framework-runtime-errors`, `nextjs-signals`, `wordpress-signals` |
| Google Search Central on title links, snippets, canonical URLs, the robots meta tag, localized versions, structured data, JavaScript, AI features and [intrusive interstitials](https://developers.google.com/search/docs/appearance/avoid-intrusive-interstitials); [RFC 9309](https://www.rfc-editor.org/rfc/rfc9309); the crawler documentation of Google, OpenAI, Anthropic and Perplexity; Vercel, [The rise of the AI crawler](https://vercel.com/blog/the-rise-of-the-ai-crawler) (2024); the [Open Graph protocol](https://ogp.me/) | `search-visibility`, `conversion-blockers` |
| Nielsen Norman Group, [Scrolling and attention](https://www.nngroup.com/articles/scrolling-and-attention/) (2018) and [Inverted pyramid](https://www.nngroup.com/articles/inverted-pyramid/); web.dev, [the Vodafone case study](https://web.dev/case-studies/vodafone) (2021) | `conversion-blockers`, `results-communication` |
| Moshagen and Thielsch, [Facets of visual aesthetics](https://www.uni-muenster.de/OWMS/uploads/drafts_thielsch/pdf/moshagen_2010.pdf) (2010), the research behind VisAWI | `ui-design-review`, `site-rating-rubric` |
| Reinecke et al., [Predicting users' first impressions of website aesthetics](https://kgajos.seas.harvard.edu/papers/reinecke13aesthetics.pdf) (CHI 2013) | `ui-design-review` |
| [ISO 24495-1:2023](https://www.iso.org/standard/78907.html), plain language, and GOV.UK, [Writing for GOV.UK](https://www.gov.uk/guidance/content-design/writing-for-gov-uk) | `results-communication` |

## Development time

| Skill | Source | License | Purpose |
|---|---|---|---|
| `skill-creator` | [anthropics/skills](https://github.com/anthropics/skills/tree/c82f95bc9d46711013adb11f692bcd915f559ce0/skills/skill-creator) @ `c82f95bc9d46`; ★208k | Apache-2.0 | Authoring and evaluating the project's skills, with its evaluation loop in stage 9 |
| `mcp-builder` | [same repository](https://github.com/anthropics/skills/tree/c82f95bc9d46711013adb11f692bcd915f559ce0/skills/mcp-builder) | Apache-2.0 | The proposed MCP server after v1.0.0 |
| `web-design-guidelines` | [vercel-labs/agent-skills](https://github.com/vercel-labs/agent-skills/tree/main/skills/web-design-guidelines) @ `18e8440f8e9e`; ★35.9k; 978k installs | MIT, per its README | Reviewing the report UI's source code |
| `hallmark` | [Nutlope/hallmark](https://github.com/Nutlope/hallmark/tree/04977e15f3df) @ `04977e15f3df`; ★70.7k | MIT | Building the report UI in stage 11 as app screens, inside a `DESIGN.md` locked from the results-model mockup, so that it looks designed, not generated |
| `impeccable` | [pbakaus/impeccable](https://github.com/pbakaus/impeccable/tree/637e3adaa1ad) @ `637e3adaa1ad`; ★127k | Apache-2.0 | Auditing the report UI's accessibility, performance and responsiveness, and polishing it before it is published |
| `ponytail` | [DietrichGebert/ponytail](https://github.com/DietrichGebert/ponytail/tree/c01848810e99) @ `c01848810e99`; ★214k | MIT | The smallest change that solves each task, and reviews of a change |
| `tdd`, `diagnosing-bugs`, `writing-for-agents` and `code-review` | [mattpocock/skills](https://github.com/mattpocock/skills/tree/0cf239c83ccd) @ `0cf239c83ccd`; ★349k | MIT | Test first for new checks, diagnosing flaky tests, and editing agent definitions and skills |
| `security-audit` | [cloudflare/security-audit-skill](https://github.com/cloudflare/security-audit-skill/tree/0f8d276b99c3) @ `0f8d276b99c3`; ★88.2k | MIT | Security review of the local server in stage 11, and of the engine before v1.0.0 |
| Context7, an MCP server | [upstash/context7](https://github.com/upstash/context7) @ `c2b859dde4cb`; ★66.5k | MIT | Optional: documentation of a library not yet installed. Facts about installed libraries come from their own types and documentation, which match the pinned versions. Queries name public libraries only, and the tool never calls it |

One skill per job: skills that overlap compete for the same task and cost tokens in every session ([ADR-0024](adr/0024-second-skills-review.md)).

## Tools and libraries

| Tool | Repository | License | Adoption | Role |
|---|---|---|---|---|
| Playwright | [microsoft/playwright](https://github.com/microsoft/playwright) | Apache-2.0 | ★102.4k | Browser automation, device emulation (WebKit and Chromium) |
| Lighthouse | [GoogleChrome/lighthouse](https://github.com/GoogleChrome/lighthouse) | Apache-2.0 | ★31.4k | Performance, best-practices and accessibility audits |
| axe-core | [dequelabs/axe-core](https://github.com/dequelabs/axe-core) | MPL-2.0 (unmodified dependency) | ★8.0k | Accessibility rules engine |
| web-vitals | [GoogleChrome/web-vitals](https://github.com/GoogleChrome/web-vitals) | Apache-2.0 | ★8.7k | Reference only, not a dependency: the performance agent reads the same browser APIs and measures INP phases as its attribution build does ([ADR-0026](adr/0026-performance-live-measurements.md)) |
| pixelmatch | [mapbox/pixelmatch](https://github.com/mapbox/pixelmatch) | ISC | ★7.0k | Screenshot comparison for animation checks |
| Anthropic TypeScript SDK | [anthropics/anthropic-sdk-typescript](https://github.com/anthropics/anthropic-sdk-typescript) | Apache-2.0 | ★2.2k, official SDK | Optional Claude integration |
| Fastify | [fastify/fastify](https://github.com/fastify/fastify) | MIT | ★37.5k | Local server |
| Vite | [vitejs/vite](https://github.com/vitejs/vite) | MIT | ★84.5k | UI build |
| Zod | [colinhacks/zod](https://github.com/colinhacks/zod) | MIT | ★44.6k | Schemas for briefs, results and reports |
| Pino | [pinojs/pino](https://github.com/pinojs/pino) | MIT | ★18.3k | Structured logs, with redaction |
| Atkinson Hyperlegible Next and Mono, packaged by Fontsource | [fontsource/font-files](https://github.com/fontsource/font-files) | OFL-1.1 (unmodified fonts) | Designed by the Braille Institute | The letters of the UI and of the exported report, drawn to be told apart by people with low vision. Served from this machine and embedded in the export: no page asks a font service |
| Vitest | [vitest-dev/vitest](https://github.com/vitest-dev/vitest) | MIT | ★17.7k | Unit and golden tests |

**Reference integrations, evaluated but not bundled:** [Chrome DevTools MCP](https://github.com/ChromeDevTools/chrome-devtools-mcp) (BSD-3-Clause since 2026-12-14, ★63.8k) and [Playwright MCP](https://github.com/microsoft/playwright-mcp) (Apache-2.0, ★41.0k). This project calls Playwright and the DevTools Protocol directly, through typed and gated tools, which keeps the security boundary and resource use under its control.

## Evaluated and rejected

| Candidate | Reason |
|---|---|
| OpenAI `playwright` skill | Teaches driving a browser through a command-line tool. Our agents act only through typed, gated tools |
| `anthropics/skills` `webapp-testing` | Built around Python scripts that start and drive local apps. Not needed at development time either: the repository's tests drive browsers with Playwright in TypeScript |
| Chrome DevTools MCP skills `cookie-debugging`, `memory-leak-debugging` and others | Written for the MCP's own tools; `cookie-debugging` reads cookie values, which our privacy rules forbid |
| `github/awesome-copilot` `gdpr-compliant` | GDPR practices for codebases, not for observing a third-party page; the LGPD rules are in `privacy-guard` |
| `github/awesome-copilot` `scoutqa-test`, `quality-playbook`, `playwright-explore-website` | An external service, a codebase-oriented playbook, and a 681-byte MCP wrapper |
| k6 ([grafana/k6](https://github.com/grafana/k6), ★32.5k) | AGPL-3.0, not accepted in the shipped app; Node's own HTTP client covers the need ([ADR-0027](adr/0027-load-generator-and-gate.md)) |
| autocannon ([mcollina/autocannon](https://github.com/mcollina/autocannon), ★8.6k, MIT) | 22 dependencies for a command line the tool does not use, a p97.5 instead of a p95, and no address pinning; Node's own HTTP client covers the need ([ADR-0027](adr/0027-load-generator-and-gate.md)) |
| `garrytan/gstack` `qa` and `design-review` (MIT, ★143.9k) | Tied to that toolkit, and designed to edit code. This project only observes and reports |
| `anthropics/skills` `frontend-design` for the report UI | Hallmark does the same job, with rules for app screens and inside the locked `DESIGN.md` ([ADR-0024](adr/0024-second-skills-review.md)) |
| [obra/superpowers](https://github.com/obra/superpowers) as a whole plugin (MIT, ★339k) | Three of its skills are adapted above. Installed for development, it overlaps Ponytail and Matt Pocock's skills and adds instructions to every session |
| [thedotmack/claude-mem](https://github.com/thedotmack/claude-mem) (Apache-2.0, ★123k) | Runs a local worker and records prompts, tool inputs and tool results through hooks, with optional cloud sync. The handoff file and Claude Code's file memory already carry context, without a background service |
| `anthropics/skills` `web-artifacts-builder`, `canvas-design`, `algorithmic-art`, `theme-factory`, `internal-comms`, `docx`, `pdf` and `xlsx` | They create artifacts, art, themes, messages and documents. The tool's exports are written in code in stage 11 |
| [coreyhaines31/marketingskills](https://github.com/coreyhaines31/marketingskills) `programmatic-seo`, `ad-creative`, `marketing-psychology`, `social`, `copywriting`, `content-strategy`, `video`, `lead-magnets`, `emails` and `pricing` (MIT) | They create pages, campaigns and copy. What a page shows of them is judged by `search-visibility`, `conversion-blockers` and the deceptive patterns of `ux-heuristics` |
| [anthropics/knowledge-work-plugins](https://github.com/anthropics/knowledge-work-plugins) finance (`financial-statements`, `variance-analysis`, `reconciliation`) and small-business (`cash-flow-snapshot`, `invoice-chase`) | Accounting work, with no signal on a web page |
| The same repository's legal skills: `review-contract`, `triage-nda`, `legal-risk-assessment` and `compliance-check` | Contract and compliance work for a legal team, through its own systems. The legal signals a page shows are already in `privacy-guard`, `privacy-signals`, `ecommerce-quality` and `brazilian-conformance` |
| The same repository's `process-doc`, `runbook` and `incident-response` | A team's internal operations. Its `status-report` is adapted into `results-communication` |
| The same repository's `accessibility-review` | Written for WCAG 2.1; the project follows WCAG 2.2 |
| Chrome DevTools MCP `a11y-debugging` | Written for the MCP's own tools |
| `remotion-dev/skills` | No license |
| `trailofbits/skills` (CC-BY-SA-4.0) | Not a software license, and share-alike; Cloudflare's `security-audit` covers the development review |
| Community QA skills with fewer than 20 stars | No adoption evidence |
| Skills without a license | Not usable, whatever their popularity |

## Corrections to earlier research

The first version of this document (stage 1) contained four mistakes, corrected here:

1. **`web-design-guidelines` (Vercel) moved to development time.** It reviews source files and reports `file:line`, so it cannot review a rendered third-party page. Its rule source, `vercel-labs/web-interface-guidelines` (MIT), is adapted into `interface-guidelines`. The `vercel-labs/agent-skills` repository has no license file; its README states MIT.
2. **Cloudflare `web-perf` moved from loaded to adapted.** It depends on Chrome DevTools MCP tools and fetches web.dev pages at run time, which the tool does not allow.
3. **The OpenAI `playwright` skill was rejected** for the reason above.
4. **Locator priority.** Playwright does not publish a strict priority order; it recommends user-facing attributes and prioritizing role locators. The explicit priority list is Testing Library's. [AGENTS.md](AGENTS.md) now says so.

On 2026-12-16 ([ADR-0024](adr/0024-second-skills-review.md)): Chrome DevTools MCP changed its license to BSD-3-Clause on 2026-12-14, in commit `24602a450a49`. The adapted `debug-optimize-lcp` stays at its pinned commit, which is Apache-2.0; both licenses are permissive, so nothing else changes.

Also, the readiness ladder no longer relies on Playwright's `networkidle` state, which Playwright discourages; it uses a bounded quiet period measured by the tool and DOM stability ([ARCHITECTURE.md](ARCHITECTURE.md#troubleshooting-before-a-verdict)).
