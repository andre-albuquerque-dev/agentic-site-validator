# ADR-0006: Agent Skills format and vendoring policy

- **Status:** Accepted
- **Date:** 2026-12-13
- **Amended by:** [ADR-0049](0049-proprietary-license-and-public-repository.md): the project is proprietary, so a vendored skill needs a permissive license

## Context

The agents need domain knowledge: design and accessibility guidelines, performance budgets, testability rules, triage patterns. Writing all of it from scratch would be slow, and maintained sources already exist. The open [Agent Skills format](https://agentskills.io/specification) packages this kind of knowledge, and Anthropic, OpenAI, Vercel and Cloudflare publish skills in it.

Skills from the internet are also third-party content that ends up in model prompts. That makes them a supply-chain and prompt-injection surface, and each one comes with a license.

## Decision

### Format

- All agent knowledge lives in `skills/` as Agent Skills: one folder per skill with a `SKILL.md`, plus optional `scripts/`, `references/` and `assets/`.
- Each agent's definition lists the skills it may use. The loader validates every `SKILL.md` frontmatter against the specification at startup and in CI: `name` up to 64 characters, lowercase with hyphens and equal to the folder name; `description` up to 1024 characters.
- **Progressive disclosure:** an agent's prompt carries only the name and description of its skills. The full `SKILL.md` loads when the agent activates the skill, and reference files load on demand, only from inside that skill's folder.

### Vendored, never fetched

- Third-party skills are copied into the repository at a pinned upstream commit. Nothing is downloaded at runtime.
- `skills/skills-lock.json` records each vendored skill's source repository, path, commit, license and a SHA-256 hash of its contents. CI fails when a vendored folder no longer matches its entry.
- The upstream `LICENSE` and `NOTICE` files stay in the skill's folder, and [docs/SKILLS.md](../SKILLS.md) records the source, license, adoption and purpose.
- Admission follows the criteria in [docs/SKILLS.md](../SKILLS.md#selection-criteria): an OSI-approved license compatible with Apache-2.0, real adoption, active maintenance, a specific job, and safety.
- Updates arrive in a pull request that bumps the commit, shows the upstream diff, and updates the lock file and `docs/SKILLS.md`.

### Skills inform; code enforces

- Scripts shipped inside vendored skills are kept for license completeness but never executed. Agents act only through typed tools ([ADR-0002](0002-deterministic-checks-with-optional-llm.md)).
- Skill text cannot grant tools, permissions or budgets. Tool gating, the URL policy, redaction and load-test limits are enforced in code, whatever a skill says.

### Project-authored skills

They follow the same format, cite their references inside `SKILL.md`, and are evaluated against the fixture site.

## Alternatives considered

- **Fetching skills at runtime.** Always current, but runs are no longer reproducible, the tool needs the network, and upstream changes would alter behavior without review. Rejected.
- **Git submodules.** Keep upstream history, but complicate cloning and the one-command start, and bring whole repositories when one folder is needed. Rejected.
- **Knowledge written directly into prompts.** No reuse across agents and no provenance. Rejected.

## Consequences

- The same commit always produces the same prompts, online or offline.
- Every piece of third-party knowledge has a recorded source and license.
- Updating upstream skills is deliberate, manual work.
- The repository grows by the size of the vendored folders.
