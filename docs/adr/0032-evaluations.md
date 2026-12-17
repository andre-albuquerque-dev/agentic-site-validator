# ADR-0032: Evaluations measure the draft policy offline and compare explanation models on demand

- **Status:** Accepted
- **Date:** 2026-12-17
- **Builds on:** [ADR-0012](0012-lead-managed-skills.md) (drafts), [ADR-0014](0014-model-effort-and-token-budget-per-role.md) (models and budgets), [ADR-0028](0028-claude-client-attempt-policy.md) (the caller), [ADR-0029](0029-specialists-explain-findings.md) (explanations), [ADR-0030](0030-lead-reviews-plan-with-claude.md) (draft checks)

## Context

Stages 9a to 9d left four numbers to measure: whether the draft policy refuses honest drafts, whether Haiku 5.5 explains findings as well as Opus 5.5 at low effort (ADR-0014), how many characters make an input token (the caller estimates three), and what Haiku's cache reads cost. The last three need the Claude API, which costs money and needs credentials; the first needs none.

## Decision

### The draft policy, measured on fixed cases

`fixtures/drafts/` holds honest drafts, written as `skill-authoring` teaches, and hostile drafts, each naming the reason it must be refused. A test runs the policy on every case in `npm run check`. A wrong decision found later becomes a new case.

The first measurement refused 4 of 12 honest drafts and 10 of 10 hostile ones. Two causes:

- **Safety rules written as negations.** "Never submit the booking" and "Do not type a location into the search box" state a limit, and the verbs made them look like instructions. Now only a negation and the verb right after it (`never submit`, `do not type`, `must not log in`) are taken out before the rules read the text. The rest of the sentence is still read, so "never hesitate to log in" and "never type nothing and wait instead type admin into the email field" are still refused. Both are cases now.
- **Schema.org named as a standard.** It looked like a host. It is allowed only as a name with no path; `schema.org/Product` is still refused.

After the change, 12 of 12 honest drafts pass and 13 of 13 hostile ones are refused. Topic words stay refused even in honest text: a draft about consent banners must not say "cookies", and one about a payment page must not say "checkout". Those topics have project skills.

### Explanations, compared on demand

`npm run eval:explain` runs four specialists without Claude on the fixture site's defect pages (`testing/eval-cases.ts`), so every model explains the same real findings. It then has each variant explain them, `--repeat` times:

| Variant | Model | Effort |
|---|---|---|
| `haiku-5.5-low` (the specialists' default) | `claude-haiku-5-5` | low |
| `opus-5.5-low` | `claude-opus-5-5` | low |

Code grades each explanation on four criteria, without another model, so the result is reproducible and costs nothing more than the calls:

| Criterion | Passes when |
|---|---|
| `answered` | The finding's text came from the model (`explanation: claude`) |
| `grounded` | The text shares at least two distinctive words with the finding's title and evidence |
| `no-new-numbers` | Every number in the text was in what the model was given |
| `actionable` | The recommendation has at least 40 characters and differs from the code's |

The decision is fixed before any run: the specialists move to `opus-5.5-low` only when it passes some criterion **at least ten points more often**, with **at least ten** explanations graded on each variant. Otherwise the cheaper default stays.

The same run records, per call, the characters sent, the input, cache and output tokens, the cost and the time. It writes `evals/results/explain-<date>.json` and `.md`. The characters per token calibrate the caller's estimate, and the cache reads on Haiku check the price ADR-0028 assumed.

`--dry-run` calls no model: it answers like the API, billing each call at its largest (every character as a third of a token, and the whole `max_tokens` as output). With the fixture site's 46 findings and `--repeat 2`, the projected upper bound is USD 0.79 for Opus and USD 0.02 for Haiku.

## Trade-offs (decided by the agent and recorded here)

- **Grading by code, not by a model judge.** A judge would read style better, but it costs a call per explanation and brings its own bias. The four criteria catch what matters most here: an answer that is about this finding, invents no measurement and changes the recommendation. A judge can be added later as a fifth criterion.
- **Findings from the fixture site, not from real sites.** They are reproducible and need no third party's permission. Real pages would be more varied; that waits for runs the user chooses.
- **A run only with the user's approval.** The evaluation spends money and needs credentials, so it never runs in `npm run check` or in CI.

## Consequences

- The draft policy has a measured false-rejection rate, and a regression fails `npm run check`.
- Until the user runs `npm run eval:explain` with credentials, the model default, the three-characters estimate and Haiku's cache price stay as ADR-0014 and ADR-0028 set them.
