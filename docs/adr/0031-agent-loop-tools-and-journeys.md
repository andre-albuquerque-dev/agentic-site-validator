# ADR-0031: Claude calls tools in a short loop: skills load on demand, and the lead's journeys run through the safe executor

- **Status:** Accepted
- **Date:** 2026-12-16
- **Builds on:** [ADR-0009](0009-adaptive-scenario-planning.md) (adaptive scenarios), [ADR-0011](0011-typing-in-search-fields.md) (safe actions), [ADR-0012](0012-lead-managed-skills.md) (skills), [ADR-0028](0028-claude-client-attempt-policy.md) (the caller), [ADR-0029](0029-specialists-explain-findings.md), [ADR-0030](0030-lead-reviews-plan-with-claude.md)

## Context

Stage 9c assigns skills but puts none in a prompt, and ADR-0009 promises scenarios that Claude composes from the safe action vocabulary. Both need more than one request: a skill is read only when the model asks for it, and a composed scenario needs code that runs it. Open questions: how many tool rounds a call may take, how a skill reaches the model without loading every body, what a composed scenario may contain, which agent runs it and how its findings are judged.

## Decision

### Tool calls in the caller

`ClaudeRequest` takes tools (`claude/tools.ts`): a name, a description, a Zod input schema sent with `strict: true`, and a function. The caller loops at most `MAX_TOOL_ROUNDS = 2` times: it checks the budget before each round, runs every tool the reply asked for, returns errors as `is_error` results, and sends the assistant's blocks back unchanged, thinking included. The last round sends `tool_choice: none`, so the call always ends with the structured answer. Forced tool choice is not used: Opus 5.5 and Sonnet 5.5 reject it.

### Skills as a tool

A specialist's explanation request lists its skills by name and description after the cached prefix and offers `load_skill` (`claude/skill-tool.ts`), which returns a skill's body or one of its references. It serves only the skills of that agent's brief, drafts included, and never runs scripts. An agent with no skills gets no tool.

### Journeys the lead composes

The lead's review (ADR-0030) may add at most three journeys for the console agent. A journey is a name, a reason and at most twenty steps from a closed vocabulary: `click` or `hover` a control by role (`button`, `tab`, `menuitem`, `switch`, `checkbox`, `option`, `treeitem`) and accessible name, `scroll`, `escape`, `resize`, `wait`. There is no typing, no link role and no selector. Code drops a journey whose click or hover names a word on the executor's deny list, and at run time the executor classifies every element again before it acts, so a journey that names "Buy now" or points at a link does nothing.

Accepted journeys go to the console agent's brief with the scenario `console.proposed-journeys`, which the catalog never selects by itself. If the agent's plan is full, its lowest-risk scenario leaves, as for a promotion. The agent runs each journey on its own fresh desktop load (`scenarios/journey.ts`), attributes each error to the step that raised it, and reports `console.no-journey-errors` (consistency oracle, at most zero errors, major). A journey that raised errors runs again on new loads, one follow-up of the agent's budget, so an error seen twice is `confirmed` and one seen once stays `possible`. The browser's messages about requests stay with the network agent.

## Trade-offs (decided by the agent and recorded here)

- **Journeys only for the console agent.** Its oracle needs no expected result: a control that throws is wrong in any order. Journeys for the visual or DOM agents would need an oracle per journey, which the model would write; that waits for evaluations (9e).
- **One fresh load per journey,** instead of a reload inside one session. Up to three more loads (six with confirmation) on a page the run already loads several times, in exchange for journeys that cannot explain each other's errors and no new navigation on the live view.
- **Two tool rounds.** Enough to load a skill and one of its references; more rounds cost a full prompt each. 9e measures whether explanations use them.
- **Roles, not selectors.** A selector from the model could point anywhere; a role and a name reach only what assistive technology sees as a control, and the deny list reads the same name.

## Consequences

- With Claude off, no journey exists and reports are unchanged.
- A page that tells the lead to click "Checkout" gets no such journey, and the drop is in the review note.
- Each journey costs a page load; the lead's budget caps them at three.
