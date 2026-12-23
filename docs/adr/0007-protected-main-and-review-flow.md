# ADR-0007: Protected `main` and the review flow

- **Status:** Accepted
- **Date:** 2026-12-13
- **Amended by:** [ADR-0049](0049-proprietary-license-and-public-repository.md): pull requests from others are not accepted, and two more rulesets protect `main`

## Context

The maintainer wants every change, including their own, to reach `main` through a branch and a pull request. Changes from anyone else must be reviewed and approved by the maintainer. Only the maintainer approves, merges and deletes; anyone can view, clone and fork. GitHub never lets the author of a pull request approve it.

## Decision

### Access

The repository is public. The maintainer is its only collaborator, with the admin role. Everyone else contributes from a fork, so only the maintainer can merge, delete branches or change settings.

### Ruleset `protect-main`

An active repository ruleset on the default branch:

- blocks deleting the branch and force pushes;
- requires a pull request with one approving review from a code owner (`.github/CODEOWNERS` assigns every path to the maintainer);
- dismisses approvals when new commits are pushed, and requires the latest push to be approved by someone other than its author;
- requires every review conversation to be resolved;
- allows merge commits and rebase merges. Squash merging is disabled so each pull request keeps its commit history.

### The maintainer's own pull requests

The admin role can bypass the ruleset in pull-request-only mode. The maintainer can merge their own pull request without an approval, using **Merge without waiting for requirements to be met**, but cannot push to `main` directly. On 2026-12-13, a direct push to `main` was rejected with `GH013: Changes must be made through a pull request`.

### Status checks and settings

- Required status checks (lint, type check, tests, license check and dependency audit) are added to the ruleset when CI exists, in stage 2 of the [roadmap](../ROADMAP.md).
- Auto-merge is off, and merged branches are deleted automatically.
- Secret scanning with push protection, Dependabot alerts and security updates, and private vulnerability reporting are on ([SECURITY.md](../../SECURITY.md)).

## Consequences

- Every change, the maintainer's included, has a pull request with its description, history and checks.
- Outside changes cannot land without the maintainer's approval and, from stage 2, passing checks.
- The maintainer's own pull requests have no second reviewer. GitHub records each bypass, and CI still runs.
- If collaborators are added later, the rules apply to them unchanged; only the admin role can bypass.
