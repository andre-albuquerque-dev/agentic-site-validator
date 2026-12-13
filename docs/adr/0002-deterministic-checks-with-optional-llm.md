# ADR-0002: Deterministic checks, with Claude as an optional layer

- **Status:** Accepted
- **Date:** 2026-12-13
- **Amended by:** [ADR-0014](0014-model-effort-and-token-budget-per-role.md) (model, effort and token budget per role)

## Context

The agents must be smart: adapt to very different sites, troubleshoot obstacles, retry before a verdict and explain findings clearly. A language model does this well. But the tool is open source and runs on the user's machine, so:

- it must work for anyone who clones it, without an account or a bill;
- results must be reproducible, so agents can be tested against a fixture site on every pull request;
- pages and network traffic can contain personal data, which should not leave the machine without need ([ADR-0005](0005-local-first-privacy-and-lgpd.md)).

## Decision

### Every check is deterministic code

Each check runs on open-source tooling: Playwright, Lighthouse, axe-core and web-vitals. Without Claude, agents still adapt and troubleshoot through explicit rules: the readiness ladder, obstacle handling, verification on a second observation, retries with backoff and a circuit breaker ([ARCHITECTURE.md](../ARCHITECTURE.md#troubleshooting-before-a-verdict)).

### Claude adds reasoning when the user enables it

When credentials are present in the user's environment, Claude adds:

- an adaptive run plan and briefs (`lead`);
- diagnosis of failed steps, acting only through typed, gated tools;
- plain-language explanations and root-cause hypotheses (specialists);
- an optional review of screenshots, only when the user opts in (`visual`);
- the written verdict, which must cite finding IDs (`judge`).

### How Claude is integrated

- **Messages API with a local agent loop,** through the official Anthropic TypeScript SDK. The orchestration is code-controlled, the tools drive a browser on the user's machine, and run data stays local.
- **Model and effort per role,** always set explicitly, with adaptive thinking: the lead on `claude-opus-5-5` at `high`, the judge on `claude-sonnet-5-5` at `medium`, specialists on `claude-haiku-5-5` at `low`. Superseded in detail by [ADR-0014](0014-model-effort-and-token-budget-per-role.md), which also sets token budgets.
- **Structured outputs** for agent results, validated again with Zod at the boundary.
- **Tools are typed and validated before they run.** There is no shell tool, and navigation cannot leave the target origin.
- **Refusals are handled:** every response checks `stop_reason` before reading content, and requests opt into the API's server-side refusal fallbacks where the model offers them ([ADR-0014](0014-model-effort-and-token-budget-per-role.md#refusals)).
- **Prompt caching** of the stable prefix: tool definitions, the system prompt and skill metadata.
- **Credentials come from the environment** (`ant auth login` or `ANTHROPIC_API_KEY`). The app never stores them.
- **Token usage is shown per agent** in the report.

## Alternatives considered

- **Language model only.** Simpler agents, but every run would cost money, results would vary between runs, and page data would always leave the machine. Rejected.
- **Claude Managed Agents.** Anthropic would host the agent loop, while the browser tools would still run locally. It is in beta, bills session runtime on top of tokens, and keeps session history until it is deleted. A local loop keeps run data on the machine and lets the lead agent enforce budgets and cancellation directly. Rejected for now.
- **Local open-weight models.** Keeps data local, but needs gigabytes of disk and memory, against the requirement not to burden the user's machine. Can be revisited behind the same interface.

## Consequences

- The tool is free to run and fully functional without Claude.
- Golden tests against the fixture site are deterministic.
- There are two paths to test. Claude-assisted behavior gets its own evaluations, run on demand because they cost tokens.
- Without Claude, quality depends on the rules, so rules and fixture coverage are first-class work.
