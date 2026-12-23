# ADR-0036: The UI is tested end to end in Chromium, the tool validates its own report page, and no screenshot is ever kept

- **Status:** Accepted
- **Date:** 2026-12-17
- **Builds on:** [ADR-0005](0005-local-first-privacy-and-lgpd.md) (local first, data minimization), [ADR-0034](0034-local-server-api.md) (the local server), [ADR-0035](0035-ui-and-html-export.md) (the UI)
- **Amended by:** [ADR-0043](0043-design-grade-and-review.md): an image of the page goes to Claude when the user asks for its opinion of the design, and is still never kept; [ADR-0044](0044-a-report-for-the-owner-of-the-site.md): what the report page still asks a review for

## Context

Stage 11 is accepted when end-to-end tests cover starting, following, reading and exporting a run, and the report page passes the tool's own validation. Stage 11c does both. It also had to settle the device gallery that the roadmap listed, since no agent kept screenshots.

## Decision

### No screenshot is kept

The maintainer decided that the tool never stores a screenshot. Agents may still take masked screenshots in memory to evaluate a page, and discard them when the run ends. Reports, exports and the disk hold no image.

The `screenshot` evidence kind is removed from the report schema, so no agent can attach a stored image to a finding. No agent ever produced one, so no stored report changes. The device gallery leaves the roadmap, and the report shows the device matrix instead. `PRIVACY.md`, the agent prompts and the skills that mentioned screenshot crops as evidence now say that screenshots are analysed in memory and never kept.

### End-to-end tests through the UI

`apps/server/src/ui.e2e.test.ts` builds the UI with Vite, serves it from the real server and drives it in Chromium. Runs are scripted (`scriptedRun`), so each test decides when a run ends and the tests take about 12 seconds. The browser console must stay clean in every test.

| Test | What it proves |
| --- | --- |
| A run through the UI | Starting, the empty-address message, the live screen, the move to the report, and the three exports: JSON, JUnit and the standalone HTML. |
| The load test | The ownership token and where to publish it, the confirmation dialog, and the answer reaching the run. |
| Cancel | A cancelled run keeps its report, marked cancelled. |
| A second start | It follows the run already going. |
| Reach | A long address stays inside its title at 375 px, and the skip link moves focus to the content without changing the screen. |
| The stored report | A real report opens, and its links move within the page. |
| Delete | A report is deleted only after the second click. |

### The tool validates its own report page

`apps/server/src/self-validation.e2e.test.ts` runs the real engine, its six agents and Lighthouse, against the built UI showing the real report from the fixture site. No check may fail, and the grade must be A or B. It takes about 80 seconds.

In one of six local runs with the browser tests running beside it, one check failed and did not fail again. The log did not keep which check, and the likely cause is a lab metric that depends on the CPU. The test now gets one more try, which tells a busy machine from a regression, since a regression fails both times. On a failure, it prints each failed check with what was measured.

Running it found five problems, each now fixed:

- **A real UI bug:** verdict sentences linked to finding IDs that no element on the page carries (`dom.fragment-targets`, failed). A cited ID now points to the incident that holds it, a check ID to its row, and an ID with no element gets no link.
- **A false positive in the engine:** `network.cache-policy` treated `/api/reports/<uuid>` as a content-hashed file, because a UUID segment looks like a hash. A content-hashed file now needs an extension, as bundlers always keep one.
- **No compression:** the server now gzips text over 1 KB when the browser accepts it (`network.text-compression`). It uses Node's `zlib`, with no new dependency.
- **Cache headers:** the UI's hashed assets are cached for a year, and the API answers `no-store`, since a report holds what a run saw.
- **Test IDs:** sections, incident cards, area cards and the summary cards carry `data-testid` (`dom.repeated-items`).

After the fixes the page scores A (99). These checks still ask for a review. Each is a heuristic made for public sites, and each is accepted here:

| Check | Why it stays |
| --- | --- |
| `dom.share-preview` | The page is local and never shared as a link, so it needs no preview image. |
| `dom.server-rendered` | The UI is a local single-page app by design (ADR-0035). It has no crawler to serve. |
| `dom.testable-locators`, `dom.dynamic-locators` | Citation links share names such as "WCAG 2.2, 2.5.8" across rows. Each is reached through its row, whose ID names the check. |
| `performance.savings` | Lighthouse estimates small savings on a page served from the same machine. |

### Two more bugs the end-to-end tests found

- **The run's end could be lost.** After the user answered the load-test confirmation, the live screen updated its state from a copy taken before the answer. If the run ended while the answer was in flight, that copy erased the end, and the screen never moved to the report. The screen now updates from the current state.
- **A second start logged an error.** The start screen sent the request and got `409`, which the browser logged as an error. It now asks for the active run first and follows it. The `409` path stays for two tabs that start at the same moment.

### Design audit

The `web-design-guidelines` rules, already adapted in `skills/interface-guidelines`, were checked against the UI's source. Two items were missing and are now added:

- a skip link to the content, which moves focus without touching the hash route;
- `translate="no"` on report IDs, the ownership token and the product name.

The Hallmark sweep (`--scope app`) on the screens ends with 0 FAIL, two Reflex waivers and two Finish answers, each with its reason in the stamp at the top of `app.css`. The new waiver covers a paragraph inside a closed `<details>` element, which the sweep measures although the browser does not render it.

### CI

Both end-to-end files drive Chromium, so on Node 26 `VITEST_SKIP_BROWSER=1` leaves them out, as it does for the engine's browser tests. Node 24 runs them. `playwright` and `vite` are now development dependencies of `apps/server`, at the versions the lockfile already holds.

## Consequences

- A change that breaks starting, following, reading or exporting a run fails CI.
- The report page is held to the same checks as any site the tool validates, and a new failure there fails CI.
- The engine is fixed for every site: an extensionless API path that ends in a UUID no longer counts as a hashed file.
- No feature may write page images to disk or into a report.

## Alternatives considered

- **A real engine run for every UI test:** each would take a minute and depend on the machine's speed. Scripted runs test the UI, and one real run tests the page.
- **`@fastify/compress`:** one more dependency for about 30 lines on Node's `zlib`.
- **Keeping masked screenshots for a gallery:** rejected by the maintainer. A screenshot can still show personal data that masking missed, and the device matrix already gives each check's result on each device.
