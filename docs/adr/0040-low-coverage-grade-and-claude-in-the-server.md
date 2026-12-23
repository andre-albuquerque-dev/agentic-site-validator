# ADR-0040: Low coverage caps the grade, and the server offers Claude when it is started with it

- **Status:** Accepted
- **Date:** 2026-12-22
- **Builds on:** [ADR-0002](0002-deterministic-checks-with-optional-llm.md) (Claude is optional), [ADR-0023](0023-quality-foundations-and-measures.md) (measures), [ADR-0033](0033-judge-scores-by-code.md) and [ADR-0037](0037-real-site-audit-and-rubric-per-check.md) (the rubric)
- **Changes:** [ADR-0034](0034-local-server-api.md) (Claude was refused with `403`)
- **Amended by:** [ADR-0042](0042-every-failure-lowers-the-grade.md): an agent without a result holds the grade at B too, and older reports are graded again when opened; [ADR-0043](0043-design-grade-and-review.md): a second checkbox, for Claude's opinion of the design

## Context

Two promises of the report and the README did not hold.

- **The grade.** When WebKit could not open `example.com` ([ADR-0038](0038-public-roots-for-webkit-on-windows.md)), 38 of 110 check results were inconclusive and the page still got an A, 99 of 100. An inconclusive check takes no points, and the grade was withheld only for whole areas without coverage. Evaluation coverage missed it too: it counts a check once, and each one had concluded on some other device.
- **Claude.** The README offers it as an option, and the engine has it since stage 9, but the server refused it. No user could turn it on.

## Decision

### The grade

- **Result coverage** counts one result per check and device: those that concluded, over those that applied. The verdict carries it.
- **Under 0.8, the grade is capped at B.** It is the threshold the release recommendation already uses: more than one result in five is unknown. A lower cap, for a confirmed critical incident, wins.
- **Under 0.5, there is no grade,** as when the areas without coverage hold more than half of the weight.
- The score does not change, so its arithmetic can still be redone. The grade's note says what capped it, the report warns above the grade, and the limits and the release recommendation name it.

### Claude

- Off by default, behind two choices. The server offers it only when started with `ASV_CLAUDE=1`; then each run has a checkbox, unchecked, that says what is sent and who pays. Without the variable, a request for it still gets `403`.
- The SDK finds the credentials: an `ant auth login` profile or `ANTHROPIC_API_KEY`. The tool never asks for a key, stores one or shows one. The variable is separate so that a key set for another program never turns on a paid call.
- Without a valid credential, the calls fail, the run finishes, and the report says that Claude did not write the text.

## Alternatives considered

- **Lowering the score by the share left unchecked.** It would invent points for problems nobody saw. Rejected.
- **Only a warning.** The letter is what people copy into a message, and it would still say A. Rejected.
- **Taking Claude out of the README until later.** The layer is done, tested and evaluated. Rejected.

## Consequences

- A site that blocks some devices, or a machine that loses an engine, can no longer get an A.
- Reports saved before this decision keep their grade, and show no warning.
