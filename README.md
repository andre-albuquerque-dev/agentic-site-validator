# Agentic Site Validator

> Multi-agent website quality validation. A lead agent coordinates specialist agents that check visual integrity, responsiveness, DOM testability, console, network and performance, and a judge agent rates the site from the full report.

🚧 **Status: early development.** This README describes the target product. Progress is tracked in the [roadmap](docs/ROADMAP.md).

## What it will do

Clone the repository, run one command, open the local app, paste a URL and get a report covering:

| Area | What the agent checks |
|---|---|
| Visual integrity | Broken layouts, broken images and elements, error messages visible on the page |
| Responsiveness | Galaxy S25, Galaxy S25 Ultra, iPad Air (5th gen), iPhone 17, iPhone 16 Pro Max, and 19", 24" and 32" desktop screens |
| DOM & testability | HTML structure, plus suggestions for `id`, `data-testid` and class names |
| Console | Errors and warnings, explained in plain language |
| Network | Failed APIs and requests, slow or heavy responses |
| Performance | Core Web Vitals and load metrics; load tests only on targets you own |

The report shows the total run time, every check performed, how long each agent took, the steps it ran and the final verdict.

## How it works

- **Lead agent** plans the run, briefs each specialist (task, expected output, techniques) and coordinates retries.
- **Specialist agents**, one per area, each with Agent Skills for its domain, troubleshoot and retry before reaching a verdict.
- **Judge agent** rates the site from the full report, using performance and maintainability criteria and public benchmarks.

Every check runs on open-source tooling such as Playwright, Lighthouse and axe-core. Claude is optional: when configured, it adds reasoning to the agents. Without it, the tool still runs every check.

## Principles

- **Local-first and private.** Runs on your machine with no telemetry. Reports stay local, and personal data and secrets are redacted (LGPD).
- **Safe by default.** Single-page analysis, resource limits that protect your computer, and load testing only on targets whose ownership is verified.
- **Engineered like a product.** Typed contracts, tests against a fixture site with known defects, and CI on every pull request.

## Documentation

| Document | Contents |
|---|---|
| [Architecture](docs/ARCHITECTURE.md) | Components, life of a run, agent contract, safety and privacy |
| [Agents](docs/AGENTS.md) | What each of the eight agents checks, how it troubleshoots and which skills it uses |
| [Skills and tooling](docs/SKILLS.md) | Every skill and library, with source, license and evidence of adoption |
| [Device matrix](docs/DEVICES.md) | The eight device profiles and where each value comes from |
| [Decision records](docs/adr/) | Why the main technical decisions were made |
| [Roadmap](docs/ROADMAP.md) | Stages and acceptance criteria |

## Contributing

`main` is protected. Every change, including the maintainer's, goes through a branch and a reviewed pull request. See the [contributing guide](CONTRIBUTING.md), the [Code of Conduct](CODE_OF_CONDUCT.md) and the [security policy](SECURITY.md).

## License

[Apache License 2.0](LICENSE). Third-party skills and libraries keep their own licenses, listed in [docs/SKILLS.md](docs/SKILLS.md).
