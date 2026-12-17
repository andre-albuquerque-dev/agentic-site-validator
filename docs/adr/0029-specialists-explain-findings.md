# ADR-0029: Specialists explain their findings in one batched call, after the code has decided

- **Status:** Accepted
- **Date:** 2026-12-16
- **Builds on:** [ADR-0002](0002-deterministic-checks-with-optional-llm.md) (Claude is optional), [ADR-0013](0013-privacy-rules-for-agents.md) (privacy), [ADR-0014](0014-model-effort-and-token-budget-per-role.md) (budgets), [ADR-0019](0019-check-catalog-and-results-model.md) (check catalog), [ADR-0028](0028-claude-client-attempt-policy.md) (the caller)

## Context

Stage 9b gives the specialists their Claude step. Every check is already code, and so is every finding's title, severity, confidence, evidence and references. A finding's description and recommendation are written from templates, so they are correct but generic. The open questions: what Claude may change, when it is called, what it sees, and what the report says when it is not called.

## Decision

- **After the agent, once.** When the run has the `claude` option on and the engine has a client, the runner sends one batched call per agent after the agent's own code has returned. An agent with no findings costs nothing.
- **Claude rewrites two fields.** Only `description` and `recommendation` change, within the contract's limits (600 and 400 characters). Severity, confidence, title, evidence, references and check results stay as code wrote them, so Claude can make a finding clearer but never move a result or a grade. An answer with any other field fails the schema.
- **What Claude sees:**
  - the cached prefix: `agents/shared.md` and the agent's definition, without their frontmatter;
  - then each finding with its check from the catalog (what it verifies and its oracle, with the source), so Claude explains with the check's own references instead of choosing others;
  - evidence trimmed to 300 characters per item, inside a `<findings>` block that says page text is data.
- **Redacted first.** The whole per-run part of the prompt goes through the run's redactor before it is sent ([ADR-0013](0013-privacy-rules-for-agents.md)). The privacy test puts a synthetic e-mail, CPF and phone in a finding and checks that none reaches the request.
- **At most eight findings per call,** the most severe first, which fits the 3,000-token output limit of a specialist. The rest keep their code text.
- **Every finding says how its text was written** in `explanation`: `claude`, or why not: `budget` (the budget could not hold the call, or the finding was past the eighth), `refused` (Claude declined) or `failed` (truncated, invalid, an API error, or left out of the answer).
- **One budget per agent per run**, shared by all its calls ([ADR-0028](0028-claude-client-attempt-policy.md)). The agent's `llm` usage carries calls, tokens, cache use, cost, escalations and refusals.
- **Nothing fails because of Claude.** The step `claude.explain` records the outcome: `passed` when every finding was explained, `inconclusive` otherwise, `failed` if the explainer itself broke. The agent's status never changes.

## Consequences

- With Claude off, reports are unchanged: no `explanation`, no `llm`.
- The report can show, per finding, whether its text is Claude's, and per agent, what Claude cost.
- Skills are not in the specialists' prompt yet. Loading a skill body is a decision the model makes, which needs a tool call and so a second round trip; stage 9c brings the tool loop with the lead, and stage 9d measures whether specialists' explanations improve enough with skills to pay for it.

## Alternatives considered

- **Claude writes the whole finding.** More fluent text, but the severity and confidence would come from a model, and the same page could get a different grade on each run. Rejected: results stay deterministic.
- **One call per finding.** Simpler prompts, but the cached prefix would be paid for again on each call and a page with many findings would multiply the cost. Rejected for the batch.
- **Explain inside each specialist.** It would let an agent use Claude mid-analysis, but every agent would repeat the same plumbing. Rejected: the runner does it once for all; an agent that needs Claude mid-analysis can ask for it later.
- **Send skill bodies with every call.** No round trip, but the prefix would grow by tens of thousands of tokens for findings that do not need them. Rejected for 9b.
