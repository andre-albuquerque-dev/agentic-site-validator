# ADR-0046: Every agent knows what the page is for, and how it is testing it

- **Status:** Accepted
- **Date:** 2026-12-22
- **Builds on:** [ADR-0009](0009-adaptive-scenario-planning.md) (scenarios by page type), [ADR-0029](0029-specialists-explain-findings.md) (Claude explains the findings), [ADR-0043](0043-design-grade-and-review.md) (the designer's review)

## Context

The plan already ranked the scenarios by page type, but no agent was told why. The field for test techniques in a brief was always empty. With Claude on, the model that explains a finding saw the finding and its rule, and not whether the page is a store or a manual. The ISTQB principle the project follows says that testing is context dependent: the same broken button hurts each of them differently.

## Decision

`scenarios/test-basis.ts` holds two tables, written by hand and read by code:

1. **By page type:** what a visitor comes to do, and what fails them the most there, worst first.
2. **By scenario:** the ISTQB technique it applies and where, such as "boundary value analysis: the width where a failure starts, down to 320 CSS px". A test keeps it in step with the catalog.

They are used in three places:

- **In every brief:** the techniques of the agent's own planned scenarios.
- **With Claude on:** the agents that explain findings and the designer receive the purpose, the risks, the language and the technologies of the page. The explainers also get the techniques.
- **In the report:** the method section says what the page has to get right and what the specialists looked at first.

Two limits:

- **Context never changes a result.** It does not touch a check, a severity or a grade, so two pages with the same failure lose the same points whatever they are for.
- **No text of the page goes in.** The context holds only facts recognized by code and sentences of ours, because page text is data that an agent must not take for instructions.

## Alternatives considered

- **Ask Claude to write the context per page.** It would cost money in every run and could differ each time, and the tool must work without it. Rejected.
- **Weigh failures by page type.** Two reports would no longer compare, and a page recognized wrongly would get a wrong grade. Rejected.

## Consequences

- A new scenario needs its technique, or a test fails.
- When the type is not recognized, the general purpose is used and the report leaves the paragraph out.
