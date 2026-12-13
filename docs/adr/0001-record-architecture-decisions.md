# ADR-0001: Record architecture decisions

- **Status:** Accepted
- **Date:** 2026-12-13

## Context

The project is built in stages, and every change reaches `main` through a reviewed pull request. Reviewers and future contributors need to know why the design is the way it is, not only what it is. Decisions spread across pull request threads are hard to find later.

## Decision

Significant decisions are recorded as architecture decision records (ADRs) in `docs/adr/`, in the format described by Michael Nygard:

- **Title**, numbered in sequence: `NNNN-short-title.md`.
- **Status:** Proposed, Accepted, Deprecated, or Superseded by ADR-NNNN.
- **Context:** the forces at play, stated neutrally.
- **Decision:** what we will do, in full sentences.
- **Consequences:** what becomes easier and what becomes harder.

An ADR is added in the same pull request as the change it explains. ADRs are never deleted; a reversed decision gets a new ADR, and the old one is marked as superseded. The [index](README.md) lists every ADR.

"Significant" means a choice that is costly to reverse or that a contributor would otherwise question: a dependency with a license impact, a data-handling rule, an interface between components, or a safety limit.

## Consequences

- The reasoning behind the design stays next to the code and in its history.
- New contributors can learn the constraints before proposing changes.
- Each significant change costs a short document. Small, reversible choices do not need one.
