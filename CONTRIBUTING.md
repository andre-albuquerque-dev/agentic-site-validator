# Contributing to Agentic Site Validator

Thanks for your interest. This project accepts issues and pull requests from everyone. Please read this guide and the [Code of Conduct](CODE_OF_CONDUCT.md) first.

## How changes reach `main`

`main` is protected, and the rules apply to everyone, including the maintainer:

1. Create a branch (maintainer) or fork the repository (everyone else).
2. Name the branch `type/short-description`, for example `feat/network-agent` or `fix/retry-timeout`.
3. Commit using [Conventional Commits](https://www.conventionalcommits.org/): `feat:`, `fix:`, `docs:`, `test:`, `refactor:`, `chore:`, `ci:`.
4. Open a pull request to `main` and fill in the template.
5. CI must pass, and the code owner (@andre-albuquerque-dev) must review and approve it.
6. The maintainer merges with a merge commit or a rebase. Squash merging is disabled so that the commit history of each change is kept.

Direct pushes, force pushes and deleting `main` are blocked.

## Quality bar

- **Tests:** every check an agent performs needs a test against the fixture site, a local site with known defects, so expected findings are verified on every pull request.
- **Types:** TypeScript in strict mode. Avoid `any`; validate data at boundaries with schemas.
- **Small pull requests:** one concern per pull request, with commits that tell the story of the change.
- **Decisions:** architectural changes come with an Architecture Decision Record in `docs/adr/`.

## Development setup

You need [Node.js](https://nodejs.org/) 24.2 or later (the `.nvmrc` file pins 24) and npm, which comes with it. Nothing else.

```sh
npm ci            # install the exact versions in package-lock.json
npm run check     # everything CI runs on code: format, lint, types, tests, agents/skills/links
```

| Command | What it does |
|---|---|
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

CI runs on every pull request, on Node.js 24 and 26: the `checks` job runs `npm run check` and the build, and the `dependencies` job runs the license check and `npm audit`. Both are required before merging. Dependabot opens weekly pull requests for npm packages and GitHub Actions, which are pinned to commit SHAs.

**Adding a dependency:** prefer none. If you must, pin the exact version (`npm install --save-exact`), check its license and maintenance, and explain the choice in the pull request. TypeScript stays on 6.0 until typescript-eslint supports TypeScript 7, and `@types/node` stays on 24, the minimum runtime; `.github/dependabot.yml` ignores both upgrades until then.

## Adding or updating an Agent Skill

Skills follow the [Agent Skills specification](https://agentskills.io/specification). Every vendored skill must:

- come from a public repository with an OSI-approved license compatible with Apache-2.0;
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
