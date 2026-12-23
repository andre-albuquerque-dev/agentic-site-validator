# ADR-0035: The UI is three React screens on one locked design, and the HTML export renders the report page's own components

- **Status:** Accepted
- **Date:** 2026-12-17
- **Builds on:** [ADR-0019](0019-check-catalog-and-results-model.md) (results model and exports), [ADR-0024](0024-second-skills-review.md) (results-communication, design skills), [ADR-0034](0034-local-server-api.md) (the local server's API)
- **Amended by:** [ADR-0044](0044-a-report-for-the-owner-of-the-site.md): the design, the order of the report, the start page, the fonts and the two languages

## Context

Stage 11b gives the server from 11a its screens. A person has to be able to start a run, follow it while the agents work, then read and export the report. The report must also leave the machine as one HTML file that opens anywhere, offline, with nothing to load.

The visual design was drawn first as a results-model mockup. Stage 11 asked for that design to be locked in a `DESIGN.md` before the first screen was built, so that later screens and the export cannot drift from it.

## Decision

### One locked design

`DESIGN.md`, at the repository root, holds the system: a calm instrument panel where the evidence comes first and nothing is decoration. It covers the colour tokens, the type, the controls, the layout, the four states every screen has (loading, empty, error, full) and still motion.

Every colour and font goes through a token in `apps/web/src/styles/tokens.css`. The UI uses system fonts only: Inter or JetBrains Mono when they are installed, otherwise the system's sans and mono. Nothing is downloaded, so the UI makes no request outside the machine.

Each status has a colour pair and a shape (a tick, a cross, an exclamation mark, a dotted ring, a dash, a spinner). Colour alone never carries meaning.

### Three screens, routed by the hash

| Route | Screen |
| --- | --- |
| `#/` | Start a run, see a run already going, list, open and delete stored reports. |
| `#/runs/<id>` | The live run: stages, checkpoint counts, each agent's state, the latest checkpoints and the site profile, over the SSE stream from ADR-0034. When the run ends, the screen moves to its report. |
| `#/reports/<id>` | The report, with exports to JSON, HTML and JUnit. |

Routing by the hash keeps every route on `index.html`, so the server needs no route table for the UI and a reload never asks the server for a path it does not know. A hash that is not a route, such as `#incident-3`, scrolls to that element instead of changing screen, so links inside the report still work.

The live screen is a test status report and the report page a test completion report, in ISO/IEC/IEEE 29119-3 terms (ADR-0019). The report reads in the order that results-communication asks for: verdict, then evidence, then limits:

1. Grade, release recommendation and what to fix first.
2. Areas, verdict text, checks by ISO/IEC 25010:2023 characteristic, device matrix and incidents.
3. Measures, what could not be checked, profile and plan, timeline, agent steps, skills, privacy and environment.

### Destructive actions ask once more

Deleting one report or all of them takes two clicks: the first click turns the button into a confirmation and a "Keep" button. The confirmation for a row names the report to screen readers.

### The HTML export renders the same components

`reportHtml` renders the `ReportView` component, which is also the report page, to static markup with React's server renderer. The UI stylesheet is inlined into the file. The file carries its own Content Security Policy, `default-src 'none'; style-src 'unsafe-inline'; img-src data:`, so it can load nothing and run no script, wherever it is opened.

The export is built in the browser from the report already loaded, so the server needs no HTML route. The renderer and the stylesheet are loaded on the first export only: most visits never export, and the main bundle stays at about 230 KB instead of 523 KB.

### The server serves the built UI

`apps/server` serves `apps/web/dist` itself, with no new dependency:

- `resolveInside` refuses any path that leaves the folder: `..`, an encoded `..`, a NUL byte, bad encoding, or a sibling folder whose name starts with the folder's name.
- Every page gets a strict Content Security Policy (`script-src 'self'`, `connect-src 'self'`, `frame-ancestors 'none'`), `nosniff` and `no-referrer`.
- `/api/*` paths the API does not know answer `404` in JSON, never the UI.
- Any other path gets `index.html`, never cached.

`GET /api/config` tells the UI whether local addresses are allowed (`ASV_ALLOW_LOCAL=1`), so the start screen shows that checkbox only when the server would accept it.

`GET /api/runs/active` now answers `204` when no run is going, in place of `404`. Having no run is a normal state, and a `404` was logged as an error in the browser console on every visit to the start screen.

### What was checked

- **Unit tests:** routing, formatting, the live view's fold, every report view, the rendered report page and the export, run on a real report from the fixture site.
- **Mutation:** 21 mutants on the report views, the live fold and `resolveInside`. Each was killed by a test that passes without the mutant.
- **A real run through the UI**, driven by Playwright against the built server: start, live, report, HTML export opened from disk, delete with confirmation. The browser console logged no error.
- **The Hallmark sweep (`--scope app`)** on the three screens at seven widths, from 320 to 1920 px. It ends with no FAIL, one Reflex waived and two Finish checks answered, each with its reason in the stamp at the top of `app.css`:
  - **Waived:** long citations, which are real source titles, wrap to two lines from 1024 px up and to three at 320 px.
  - **Answered:** the checks and device tables pin their first column on a phone.
  - **Answered:** the top bar's primary button is the same recipe on a dark surface.

## Consequences

- A screen added later starts from `DESIGN.md` and the tokens, and a change to the design changes `DESIGN.md` first.
- The exported file and the report page cannot diverge, since they are one component.
- **No device gallery.** The roadmap listed a gallery of screenshots per device. In 11c the maintainer decided that no screenshot is kept: agents analyse them in memory and discard them ([ADR-0036](0036-ui-e2e-and-self-validation.md)). The report shows the device matrix.

## Alternatives considered

- **A router library:** routing by the hash does what three screens need in about 30 lines, with no dependency.
- **Building the HTML export on the server:** it would need a second copy of the renderer and the stylesheet on the server. The browser already has the report and the components.
- **`@fastify/static` for the UI:** one more dependency for one folder of files. Serving it takes about 70 lines, and the path checks are tested.
- **Web fonts:** downloading fonts would be the UI's only request outside the machine. The system fonts are close enough, and nothing leaves.
