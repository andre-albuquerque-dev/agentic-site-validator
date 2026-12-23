# ADR-0044: The report and the start page speak to the owner of the site, in words and in two languages

- **Status:** Accepted
- **Date:** 2026-12-22
- **Builds on:** [ADR-0023](0023-quality-foundations-and-measures.md) (quality foundations), [ADR-0042](0042-every-failure-lowers-the-grade.md) and [ADR-0043](0043-design-grade-and-review.md) (the two grades)
- **Changes:** [ADR-0035](0035-ui-and-html-export.md) (the design, the order of the report and the fonts), [ADR-0037](0037-real-site-audit-and-rubric-per-check.md) (how the report shows the arithmetic)

## Context

The first report was built like a test completion report for engineers: areas, a device matrix, incidents, timelines. The maintainer read one as the owner of a site would and said what was wrong with it: many technical details, none well explained; no word on the criteria and measures behind the result; a page that seemed written for a machine. The start page was a field and a list, and did not say what the tool is or why to use it.

## Decision

### The reader is the owner of the site

They want to know how good the site is, why, and what to do first. Engineers get what they need further down, folded, and in the JSON and JUnit exports, which do not change their purpose.

### From the answer to the proof

1. **Cover.** Both grades side by side, what weighs the most in each, what is already good, and the grades the first fixes lead to.
2. **Where to start.** Up to five fixes, each explained in full, with the points it gives back.
3. **Design,** by the four facets people judge a site by.
4. **Technical part,** by subject, by screen and by problem.
5. **How it was evaluated:** the stages, the rules of the grades with their numbers, and the sources behind the criteria.
6. **The record,** folded: every criterion with its result, the steps of the run, the environment and the privacy note.

### Every criterion is explained in words

Each of the 97 criteria has its own text: what happens to a visitor, why it matters and how to fix it. One small line holds what was measured, the limit, the source and who usually fixes it. The selector, the tag and the request come last, folded.

A problem is explained in full once. Elsewhere its name opens that explanation, so the report does not repeat itself.

**The report is text.** It shows no picture of the site. A version with the page's image and the problems marked on it was built and dropped: the maintainer asked for a text that explains well, not a longer report full of pictures. The standards guide the agents and get a short mention in that small line, not a lecture. The report of the page that started this change is now less than half as long as in that version.

### Two languages

Every text of the app exists in Portuguese and in English (`apps/web/src/i18n`). The app opens in the browser's language and has a button to change it. A run records its language, and what Claude writes in it is shown only to a reader of that language. A test fails when a criterion has no text in one of the two.

### A start page that explains and invites

It opens with the question a visitor already has, and the field to answer it sits in the address bar of a browser window. Inside the window, a made-up page is being corrected, with grades that the real rules give. Below it come what a report tells, why it matters, with the source of every number, how it works, who evaluates, what it is based on, and common questions. It promises nothing the tool does not do.

### A design from the idea of a corrected paper

`DESIGN.md` describes it: a report card, with the grader's points in the margin. It uses Atkinson Hyperlegible, a typeface made to be easy to read, under the SIL Open Font License. The fonts ship with the app and go inside the exported file, so nothing is downloaded, which was ADR-0035's reason to have none.

### The tool passes its own evaluation

The test of ADR-0036 still runs the tool on its own report page, now with two grades: **93 (A)** in the technical part and **88 (B)** in the design, with no failed check. What a person still has to look at: the time to the largest content on a slow phone, because the page is drawn from the run's data; the lack of a preview for shared links, which a page on one's own machine does not need; and the lack of a picture in the first screen, which is this decision.

### What does not change

Three screens routed by the hash, one component for the report page and its export, an export that runs no script and loads nothing, and two clicks to delete.

## Alternatives considered

- **A simple mode and a technical mode.** Two reports to keep in step, and a choice to make before reading either. The folded record does the same job. Rejected.
- **Let Claude write every explanation.** It costs money on every run, and two runs could explain the same problem in two ways. Texts written once work without a key. Rejected.
- **One language.** The maintainer's readers use Portuguese, and the project is read in English. Rejected.

## Consequences

- A new check needs its words in both languages before the tests pass.
- The words are part of the product, and are reviewed like code.
- The report says less about how the tool works inside. That is in the record, in this documentation and in the JSON file.
