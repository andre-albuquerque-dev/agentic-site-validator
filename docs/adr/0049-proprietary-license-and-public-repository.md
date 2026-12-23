# ADR-0049: The source is public to read, and every right stays with the author

- **Status:** Accepted
- **Date:** 2026-12-23
- **Amends:** [ADR-0006](0006-agent-skills-format-and-vendoring-policy.md) (which licenses a vendored skill may have), [ADR-0007](0007-protected-main-and-review-flow.md) (who contributes, and the rules of `main`)

## Context

The maintainer wants the repository public and to remain the only owner of the tool. The Apache License 2.0 it had until now lets anyone copy, change and sell it. The repository was private until this change, so no public version came out under that license.

## Decision

1. **All rights reserved** ([LICENSE](../../LICENSE)), in the name of André Albuquerque, for every version in the history. Reading is allowed; anything else needs written permission.
2. **What belongs to others stays theirs.** Vendored skills and adapted parts keep their licenses and notices, now in one place ([THIRD-PARTY-NOTICES.md](../../THIRD-PARTY-NOTICES.md)). New ones need a permissive license.
3. **One author.** Issues are open to everyone. Pull requests from others are not accepted, because their authors would own part of the code.
4. **The whole history is published,** the maintainer's choice over a new repository with a single commit. Before that, every commit, pull request and CI artifact was searched for credentials and personal data. Only invented examples turned up, besides the author's own name and commit address.
5. **The repository protects itself:** changes reach `main` only by pull request with CI passing, nobody can force-push or delete it, secrets are blocked before a push, and workflows from strangers wait for approval.

### The rules of `main`

| Ruleset | What it requires | Who can bypass |
|---|---|---|
| `protect-main` | A pull request with the code owner's approval, given again after new commits; resolved conversations; the current CI checks; no deletion or force push | The admin role, only in a pull request |
| `Owner reviews every change` | A pull request with the code owner's approval | The admin role, only in a pull request |
| `Protect main` | A pull request, the current CI checks, no deletion or force push | Nobody |

The last one keeps the maintainer from merging past a failed CI. When a CI job changes its name, both rulesets that name checks need the new one, or the old check waits forever.

## Alternatives considered

- **Apache License 2.0.** Open source, and anyone may sell it. Rejected.
- **PolyForm Noncommercial.** Allows use and changes without profit. Rejected: the maintainer wants to decide each use.
- **A new repository without history.** Hides the author's address and the old license file. Offered and declined.

## Consequences

- The project is no longer open source.
- GitHub's terms let its users view and fork a public repository on GitHub. A license cannot prevent that, nor stop someone from copying what they can read: it makes the copy unlawful.
- Commits from before this change still hold the Apache text. The new terms say they do not apply it, but the clearest protection would have been a history without it.
