# ADR-0034: The local server runs one validation at a time, streams it over SSE, accepts only its own names and pages, and keeps reports 30 days

- **Status:** Accepted; Claude in the server changed by [ADR-0040](0040-low-coverage-grade-and-claude-in-the-server.md)
- **Date:** 2026-12-17
- **Builds on:** [ADR-0003](0003-typescript-playwright-monorepo.md) (Fastify on `127.0.0.1`), [ADR-0005](0005-local-first-privacy-and-lgpd.md) (local storage and retention), [ADR-0008](0008-orchestrator-and-evidence-board.md) (the event log), [ADR-0019](0019-check-catalog-and-results-model.md) (exports), [ADR-0020](0020-resource-aware-admission.md) (resources)

## Context

Stage 11 gives the engine a server and a UI. Until now the engine ran only inside tests, with fakes or with one agent at a time. The server must start a run, stream it live, let the user cancel it or confirm a load test, store the report and export it as JSON and JUnit, without opening the machine to other sites or other hosts.

Stage 11 is split in three pull requests:

- **11a**, this one: the engine's real wiring, the API, the live stream, storage and the JUnit export.
- **11b:** `DESIGN.md`, the React screens and the standalone HTML export, rendered from the same components as the report page.
- **11c:** end-to-end tests through the UI and the design audits.

## Decision

### The engine's real wiring

`openEngine` opens one browser pool behind its egress proxy (ADR-0016) and gives `runValidation` the six specialists, reconnaissance, captures, live sessions and the Lighthouse lab. The server opens one per run and closes it when the run ends, so no browser stays open between runs.

### One run at a time

A run already sizes its browsers to the whole machine (ADR-0020). A second run would only compete for the same memory, so the server refuses it with `409` and the running run's ID.

### API

| Method and path | What it does |
| --- | --- |
| `POST /api/runs` | Starts a run from `{ url, options }`; `202` with the run's ID |
| `GET /api/runs/active` | The running run, or `204` when none is going (ADR-0035) |
| `GET /api/runs/:id` | The run's state, including a load test that waits for confirmation |
| `GET /api/runs/:id/events` | The live stream |
| `POST /api/runs/:id/cancel` | Cancels the run; the report keeps what finished |
| `POST /api/runs/:id/confirm-load-test` | Answers the load test's confirmation, `{ accept }` (ADR-0004) |
| `GET /api/reports` | Stored reports, newest first, each with the date it will be deleted |
| `GET /api/reports/:id` | The JSON report; `?download=1` saves it as a file |
| `GET /api/reports/:id/junit.xml` | The JUnit export; `?failOnReview=1` fails `review` checks |
| `DELETE /api/reports/:id`, `DELETE /api/reports` | Deletes one report, or all of them |

Run IDs are UUIDs, checked before any lookup, so no request can name another file.

### The live stream

The stream uses Server-Sent Events from Fastify's raw response, without a new dependency. Each message carries an `id`, and the server sends three kinds of message:

- `event`, one bus event;
- `confirm`, the load test's plan waiting for an answer;
- `done`, the run's end, after which the stream closes.

The server keeps every message for the run's life and for its last five finished runs. A view that connects late gets the whole run. A view that reconnects sends `Last-Event-ID` and gets only what it missed. A comment every 15 seconds keeps proxies from closing an idle stream.

### Only its own names and pages

Listening on `127.0.0.1` does not stop a page in the user's own browser from calling the server:

- **DNS rebinding:** a page can give a loopback address to its own host name and call the server under that name.
- **Cross-site forms:** a plain form can post across sites.

So every request must name the server as `127.0.0.1:<port>` or `localhost:<port>` in its `Host` header, or it gets `421`. A request that changes something has two more conditions:

- if it carries an `Origin`, it must be the server's own, or it gets `403`;
- if it is a `POST`, it must send JSON, or it gets `415`, which a plain form cannot send.

### What a run may ask for

- **Local addresses** (`allowLocal`) are refused with `403` unless the server was started with `ASV_ALLOW_LOCAL=1`, for local development only (ADR-0010).
- **Claude** is refused with `403`. The server never makes a paid call; every check runs without Claude (ADR-0002). The engine still accepts a `SendMessage` for those who wire it themselves.

### Storage

Reports are saved as one JSON file per run in `runs/`, which Git ignores (ADR-0005):

- A report is deleted 30 days after it was saved, checked when the server starts, every hour, and after each save.
- Past the 500 MB quota, the oldest reports are deleted first.
- `ASV_DATA_DIR`, `ASV_RETENTION_DAYS` and `ASV_QUOTA_MB` change the folder and the limits.
- A file that does not parse as a report is skipped, never served.

### JUnit

`toJUnit` follows ADR-0019: one suite per agent, one case per check and device.

- `failed` checks become `<failure>`.
- `inconclusive` and `not-applicable` checks become `<skipped>`, with the reason.
- `review` checks pass, with a marker in `<system-out>`. They fail only on request.

One addition to ADR-0019: an agent that failed before it reported any check gets one `<error>`, so an empty suite never reads as a pass.

### The engine read from source

The engine's package gains a `source` export condition. The server's type check and its tests resolve the engine from source, so no build has to come first. The server's build reads the engine's emitted types, and the workspaces build the engine first.

## Consequences

- The tool runs for real: a full run of the fixture's defects page through the built server took 125 seconds, streamed 155 events and stored its report (grade C, 79), and its JUnit export has 126 cases.
- A second run while one is going must wait.
- The live stream holds a run's events in memory only for the run and its last five successors; the stored report keeps the whole log.

## Alternatives considered

- **WebSockets.** The stream goes one way, from the server, and SSE gives reconnection with `Last-Event-ID` over plain HTTP. Rejected.
- **A queue of runs.** It would hold a request the user may have forgotten, for a machine that runs one at a time. A clear `409` is simpler. Rejected for now.
- **A token in every request, instead of the Host and Origin checks.** The UI and the server are one process on one port, so the checks give the same protection without a secret to hand to the page. Rejected.
- **SQLite for reports.** One file per report is enough for a local tool, is easy to delete by hand, and needs no native dependency. Rejected.
