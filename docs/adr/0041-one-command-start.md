# ADR-0041: One command installs, builds and starts the tool

- **Status:** Accepted
- **Date:** 2026-12-22
- **Builds on:** [ADR-0003](0003-typescript-playwright-monorepo.md) (the monorepo), [ADR-0034](0034-local-server-api.md) (the local server), [ADR-0039](0039-engine-security-review.md) (Chromium's sandbox)

## Context

To use the tool, a person had to install the dependencies, download two browsers, build three workspaces in order and start the server. Stage 12 asks for one command on a fresh clone, on Windows, macOS and Linux.

## Decision

`npm start` runs `scripts/start/`, which uses only what Node.js brings, since nothing is installed yet:

1. **Node.js version.** `main.js` compares it with `engines` in `package.json`. It is plain JavaScript, so an old Node.js shows a message instead of a syntax error, and the TypeScript steps load only after it.
2. **Port.** When it is taken, the start stops before a long install and says what to do.
3. **Dependencies.** `npm ci`, skipped when npm's record of what it installed matches the lock file.
4. **Browsers.** It says that they are a download, then calls Playwright's installer, which does nothing when they are there.
5. **Build,** skipped when no source changed since the last good one.
6. **Server and page.** It waits for `/api/health`, prints the address and opens the default browser, unless started with `-- --no-open`. Requests are not logged (`ASV_LOG_LEVEL`, `warn` here and `info` when the server starts alone).

It never asks for administrator rights. On Linux, two things need them, so the README gives the commands to the person: the browsers' system libraries, and, on Ubuntu 23.10 and later, an AppArmor profile that lets Playwright's Chromium start its sandbox. The profile names that Chromium alone. A program that can write to its folder could use the same permission.

The `Start` workflow runs it on fresh clones on the three systems and validates a local page through the API. The run must complete with at least 0.8 of its results concluded, which needs both browsers. It runs only when a file the start depends on changes, since Windows and macOS minutes cost more.

## Alternatives considered

- **A `prestart` script or a chain of npm commands.** It cannot explain an old Node.js, a taken port or a failed step, and repeats every step on each start. Rejected.
- **A published npm package run with `npx`.** It needs no clone, but it is a second way to ship, with its own release process. Not for v1.0.0.
- **Installing the Linux libraries with `sudo`.** A start command should not change the system or ask for a password. Rejected.
- **On Ubuntu, turning Chromium's sandbox off or the system's restriction off.** The first exposes the machine to the pages the tool opens; the second drops a protection for every program. Rejected.

## Consequences

- The first start takes minutes and downloads a few hundred megabytes; the next ones take seconds.
- A change outside the workflow's paths can break the start without the workflow running. It can be started by hand, and must be before a release.
