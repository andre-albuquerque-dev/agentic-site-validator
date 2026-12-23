# Third-party notices

Agentic Site Validator belongs to André Albuquerque ([LICENSE](LICENSE)). The components below belong to their authors and keep their own licenses. Sources, pinned versions and what each one is used for are in [docs/SKILLS.md](docs/SKILLS.md).

## Skills included as they are

`accessibility`, `best-practices`, `core-web-vitals`, `performance`, `seo` and `web-quality-audit`, from [addyosmani/web-quality-skills](https://github.com/addyosmani/web-quality-skills), under the MIT License. Each folder in `skills/` keeps its original `LICENSE`.

## Skills with parts adapted from others

The adapted parts were changed to fit this project. They keep the license of their source.

| Skill | Adapted from | License |
|---|---|---|
| `interface-guidelines` | Web Interface Guidelines, Copyright (c) 2025 Vercel Labs | MIT |
| `systematic-troubleshooting` | superpowers, Copyright (c) 2025 Jesse Vincent; skills, Copyright (c) 2026 Matt Pocock | MIT |
| | Playwright, Copyright (c) Microsoft Corporation | Apache-2.0 |
| `evidence-and-reproduction` | superpowers, Copyright (c) 2025 Jesse Vincent; skills, Copyright (c) 2026 Matt Pocock | MIT |
| `skill-authoring` | superpowers, Copyright (c) 2025 Jesse Vincent | MIT |
| | skill-creator, Copyright 2026 Anthropic, PBC | Apache-2.0 |
| `qa-orchestration` | Playwright, Copyright (c) Microsoft Corporation | Apache-2.0 |
| `performance-diagnosis` | Chrome DevTools MCP (Google) and Cloudflare's skills | Apache-2.0 |
| `security-headers`, and the header names in `packages/engine/src/analyzers/network-document.ts` | OWASP Secure Headers Project | Apache-2.0 |
| `search-visibility` | marketingskills, Copyright (c) 2025 Corey Haines | MIT |
| `conversion-blockers` | marketingskills, Copyright (c) 2025 Corey Haines | MIT |
| | knowledge-work-plugins (Anthropic) | Apache-2.0 |
| `results-communication` | knowledge-work-plugins (Anthropic) | Apache-2.0 |
| `passive-security-review` | security-audit-skill, Copyright (c) 2025-2026 Cloudflare, Inc. | MIT |

Playwright's notice: "This software contains code derived from the Puppeteer project (https://github.com/puppeteer/puppeteer), available under the Apache 2.0 license."

## Libraries and fonts

npm installs them from their own packages, each with its license. `npm run check:licenses` lists any outside the accepted ones.

## Texts of the licenses

- **Apache License 2.0:** [licenses/Apache-2.0.txt](licenses/Apache-2.0.txt).
- **MIT License**, with the copyright lines above:

> Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:
>
> The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.
>
> THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.
