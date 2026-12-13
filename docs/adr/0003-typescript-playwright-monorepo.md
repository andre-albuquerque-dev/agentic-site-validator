# ADR-0003: TypeScript, Playwright and an npm workspaces monorepo

- **Status:** Accepted
- **Date:** 2026-12-13

## Context

The tool drives real browsers, runs Lighthouse and axe-core, serves a local web app, and must start with one command after cloning. Contributors should need as few tools as possible. The report schema is shared by the engine, the server and the UI.

## Decision

- **Language:** TypeScript in strict mode, as ES modules.
- **Runtime:** Node.js 24 or later. Both current LTS lines, 24 and 26, are tested in CI.
- **Repository:** one npm workspaces monorepo with a committed lockfile:
  - `packages/engine`: orchestrator, agents, browser layer, optional LLM layer, safety and report. It has no dependency on the server or the UI, so a CLI or CI integration can reuse it.
  - `apps/server`: Fastify, bound to `127.0.0.1`.
  - `apps/web`: React built with Vite. In production the server serves the built files, so the app runs as one process on one port.
- **Browser automation:** the Playwright library, with Chromium and WebKit. Firefox is not installed, which saves disk space.
- **Supporting libraries:** Zod for schemas at every boundary, Pino for structured logs (Fastify's built-in logger), Vitest for unit and golden tests, Playwright Test for end-to-end tests, ESLint with typescript-eslint, and Prettier.

## Why

- Playwright's Node.js package is its primary implementation and includes the device registry and the test runner.
- Lighthouse and axe-core are JavaScript and run in Node.js without a bridge, and `web-vitals` runs inside the page.
- One language from the engine to the UI lets the report schema be defined once, in Zod, and shared as types.
- npm workspaces ship with Node.js, so contributors install nothing else.

## Alternatives considered

- **Python.** Playwright has a Python package, but Lighthouse needs Node.js anyway, so the tool would need two runtimes.
- **pnpm or Turborepo.** Faster installs and cached builds, but one more tool for every contributor. npm workspaces are enough at this size and can be replaced later.
- **Next.js.** Server-side rendering is not needed for a local app, and it would add weight to the build.

## Consequences

- Contributors need Node.js 24 or later. The start command checks the version and explains how to upgrade.
- The first setup downloads Chromium and WebKit, a few hundred megabytes. The start command says so before downloading.
- Strict types slow down quick experiments a little, and in return they catch broken contracts between agents at compile time.
