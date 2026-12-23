# Contributing to Agentic Site Validator

Thanks for your interest. The project belongs to its author, and all rights are reserved ([LICENSE](LICENSE)).

- **Ideas and bug reports are welcome as issues,** from everyone, under the [Code of Conduct](CODE_OF_CONDUCT.md).
- **Pull requests from others are not accepted** and are closed without review, so the code keeps a single author.

The rest of this guide is how the maintainer works.

## How changes reach `main`

`main` is protected, and the rules apply to everyone, including the maintainer:

1. Create a branch.
2. Name the branch `type/short-description`, for example `feat/network-agent` or `fix/retry-timeout`.
3. Commit using [Conventional Commits](https://www.conventionalcommits.org/): `feat:`, `fix:`, `docs:`, `test:`, `refactor:`, `chore:`, `ci:`.
4. Open a pull request to `main` and fill in the template.
5. CI must pass.
6. The maintainer merges with a merge commit or a rebase. Squash merging is disabled so that the commit history of each change is kept.

Direct pushes, force pushes and deleting `main` are blocked.

## Quality bar

- **Tests:** every check an agent performs needs a test against the fixture site, a local site with known defects, so expected findings are verified on every pull request.
- **Types:** TypeScript in strict mode. Avoid `any`; validate data at boundaries with schemas.
- **Small pull requests:** one concern per pull request, with commits that tell the story of the change.
- **Decisions:** architectural changes come with an Architecture Decision Record in `docs/adr/`.

## Code style

Code is read far more often than it is written. These rules keep it easy to read; the first one is enforced by ESLint in CI.

- **Readability budgets.** Outside tests, a function has a complexity of at most 10, at most 60 lines, at most four parameters and at most three levels of nested blocks. Past a budget, split the function by what it does, and name the parts after their job.
- **One concern per folder.** Engine code lives in folders named after what they do:

  | Folder | Concern |
  |---|---|
  | `core/` | Time, errors and small helpers every module may use; it imports nothing else from the engine |
  | `schemas/` | The contract: what crosses a boundary, as Zod schemas |
  | `safety/` | URL intake, address checks, the egress proxy, request guards, redaction, resource limits |
  | `messaging/` | The event bus and the evidence board |
  | `resilience/` | Retries and step recording |
  | `orchestrator/` | The run: plan, scheduling, supervision, one agent's lifecycle |
  | `report/` | Incidents, timeline and the report itself |
  | `browser/` | Device profiles, the browser pool and sessions, readiness, consent banners and screenshots |
  | `profile/` | Reconnaissance and the site profile: the markers read in the page, and the rules that classify them |
  | `testing/` | Test support, such as the fixture site's server; left out of the build |

  Tests sit next to the code they test. Scripts follow the same rule: `scripts/docs/` and `scripts/licenses/` each hold an entry point, its logic and its tests.
- **Rules as tables.** When behavior is a list of cases, write it as data the code walks through, not as a chain of `if`s: redaction rules, skill and agent checks, failure outcomes. Adding a case is then one line.
- **Explicit state.** Mutable state of a long operation lives in a class with private fields, such as one agent's run, not in variables captured by nested closures.
- **Errors carry meaning.** Expected failures return a result that says why (`{ reason }`) or throw a named error class; a function maps them to the status the user sees in one place.
- **Optional fields.** With `exactOptionalPropertyTypes`, build objects with optional fields through `compact()` instead of conditional spreads.
- **No dead code.** Remove code that no path reaches, even when it is tested.

## Development setup

You need [Node.js](https://nodejs.org/) 24.2 or later (the `.nvmrc` file pins 24) and npm, which comes with it. Browser tests also need the Chromium and WebKit builds that the pinned Playwright version expects, downloaded once to Playwright's cache.

```sh
npm ci            # install the exact versions in package-lock.json
npx playwright install chromium webkit   # once per Playwright version
npm run check     # everything CI runs on code: format, lint, types, tests, agents/skills/links
```

| Command | What it does |
|---|---|
| `npm start` | Installs, builds and starts the tool as a user would. `node scripts/start/smoke.ts` proves it on a fresh clone |
| `npm test` | Unit tests of every workspace (Vitest) |
| `npm run test:watch` | Tests in watch mode |
| `npm run lint` | ESLint with typescript-eslint's strict, type-aware rules |
| `npm run format` / `format:check` | Prettier: write or check formatting. Markdown is hand-formatted and not touched |
| `npm run typecheck` | Strict TypeScript in the root scripts and every workspace |
| `npm run build` | Builds the engine, the server and the web app |
| `npm run check:docs` | Validates `agents/` and `skills/`, and every internal Markdown link. Add `-- --external` to also request external URLs |
| `npm run check:licenses` | Fails if a dependency has a license outside the allowlist in `scripts/licenses/licenses.ts` |

The repository is an npm workspaces monorepo ([ADR-0003](docs/adr/0003-typescript-playwright-monorepo.md)):

| Folder | Contents |
|---|---|
| `packages/engine` | Orchestrator, agents, browser layer, optional Claude layer, safety and report |
| `apps/server` | Local Fastify server, bound to `127.0.0.1` |
| `apps/web` | React UI built with Vite |
| `scripts` | Repository checks, run directly by Node.js without a build step |

CI runs on every pull request, on Node.js 24 and 26: the `checks` job runs `npm run check` and the build, and the `dependencies` job runs the license check and `npm audit`. Both are required before merging. The `checks` job runs inside the [official Playwright image](https://playwright.dev/docs/docker) for the version `package-lock.json` pins, so Chromium, WebKit and their system libraries come preinstalled, and no package mirror can stall or fail it. Dependabot opens weekly pull requests for npm packages and GitHub Actions, which are pinned to commit SHAs.

**Adding a dependency:** prefer none. If you must, pin the exact version (`npm install --save-exact`), check its license and maintenance, and explain the choice in the pull request. TypeScript stays on 6.0 until typescript-eslint supports TypeScript 7, and `@types/node` stays on 24, the minimum runtime; `.github/dependabot.yml` ignores both upgrades until then.

## Adding or updating an Agent Skill

Skills follow the [Agent Skills specification](https://agentskills.io/specification). Every vendored skill must:

- come from a public repository with a permissive license, such as MIT or Apache-2.0;
- show real adoption (for example, a widely used repository or an official vendor source);
- be pinned to a commit SHA and recorded in [docs/SKILLS.md](docs/SKILLS.md) with its source, license and purpose;
- keep its upstream `LICENSE` and `NOTICE` files next to it.

Skills from sources without a clear license are not accepted.

## Dependencies

Only permissive licenses ship with the app: MIT, Apache-2.0, BSD, ISC, and MPL-2.0 used as an unmodified dependency. GPL and AGPL components are not accepted in the shipped application.

## Privacy and safety

- Never commit real personal data. Fixtures and test data must be synthetic.
- No telemetry or analytics of any kind.
- No feature may crawl, stress or load-test a third-party site. Load tests run only against `localhost` or targets whose ownership is verified.

## Reporting security issues

Do not open public issues for vulnerabilities. Follow [SECURITY.md](SECURITY.md).
