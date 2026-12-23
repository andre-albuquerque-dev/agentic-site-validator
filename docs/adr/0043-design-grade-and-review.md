# ADR-0043: The design has a grade of its own: measured on every run, and reviewed by Claude when asked

- **Status:** Accepted
- **Date:** 2026-12-22
- **Builds on:** [ADR-0002](0002-deterministic-checks-with-optional-llm.md) (Claude is optional), [ADR-0014](0014-model-effort-and-token-budget-per-role.md) (models and budgets), [ADR-0036](0036-ui-e2e-and-self-validation.md) (no screenshot is kept), [ADR-0042](0042-every-failure-lowers-the-grade.md) (the technical grade)
- **Amended by:** [ADR-0048](0048-design-scales-from-popular-sites.md): 22 criteria, new scales and shares, and new numbers on how far to trust them

## Context

The `visual` agent looked for what is broken: images that fail, covered buttons, clipped text. A page with nothing broken got the maximum, even one with tiny text, the browser's default buttons and a layout made of tables. The maintainer asked for an agent that judges the design as a whole. Offered two ways, to measure on this machine and let Claude look at the page when asked, or to measure only, they chose the first.

What research says about it:

- People tell four things apart when they judge the looks of a website: simplicity, variety, color and craft ([Moshagen and Thielsch, 2010](https://www.uni-muenster.de/OWMS/uploads/drafts_thielsch/pdf/moshagen_2010.pdf)). Together they follow the overall impression closely (a correlation of .80, with 512 people).
- Visual complexity weighs more than color in the first impression ([Reinecke et al., 2013](https://kgajos.seas.harvard.edu/papers/reinecke13aesthetics.pdf), 450 websites and 548 people), and that impression forms in 50 ms ([Lindgaard et al., 2006](https://tandfonline.com/doi/abs/10.1080/01449290500330448)).
- Models that see images agree with people in part. They are "approximators, not replacements" ([MLLM as a UI Judge, 2025](https://arxiv.org/html/2510.08783v1)). Designers also disagree among themselves: a kappa of .29 in [UICrit, 2024](https://people.eecs.berkeley.edu/~bjoern/papers/duan-uicrit-uist2024.pdf).

## Decision

### Two grades, never averaged

The report has a technical grade, for what works, and a design grade, for how it looks. A page can work well and look dated, and an average would hide both.

### 21 criteria, measured on this machine

Each criterion belongs to one of the four facets, reads one fact from the page and turns it into 0 to 100 points on a scale with two ends ([CHECKS.md](../CHECKS.md), Design). It is measured on a computer and on a phone. Most facts come from the page's elements, such as the size of the text or the share of it that is centered. One comes from the pixels of the first screen: how much of it is on a contour.

- The design score starts at 100, and each criterion takes a share of what is left: up to 34% for one that weighs more and 15% for the others, in proportion to the points it misses.
- Taste has no standard, so every criterion is a heuristic. It never fails, never creates a finding and never touches the technical grade. Under 80 points it asks a person to look.
- When fewer than half of the criteria could be measured, there is no design grade.
- A criterion that falls short quotes up to two short texts from the page, redacted, so its owner knows where to look.

### How far to trust the measured grade

The scales were set on 24 varied sites and checked on others, 73 in all. **The reference was one AI model's opinion of their screenshots, not people's.** What the numbers say is how well the measures agree with that opinion.

On the last sample that had not been used to set anything, 21 sites, the order of the sites agreed at .74 (Spearman) and the scores at .89 (Pearson). The measured grade was 11 points away on average and usually above. Two weights were then refit on the 73 sites to remove most of that excess, so there is no blind number for the final weights.

It separates a dated page from a current one well. It is generous with sites in the middle: a plain, orderly page with nothing to remember can get 10 to 35 points too many, because nothing in it measures badly. That is what the review is for.

### A designer's review, when the user asks

With Claude on, a second choice asks for its opinion as a designer (`agents/designer.md`). It sees the first screen on the computer and on the phone, and the whole page on the computer. It rates the four facets, says what works and suggests up to six changes, in the language of the run.

- **It does not see the measured score,** so the two halves stay independent. Each is half of the design grade.
- **The report says it is an opinion,** and shows it beside the measures.
- **Privacy.** The images for Claude are taken only when this is ticked, in that run. Every form field is covered, nothing on the disk or in the report holds an image, and the report says that Claude saw them. This is the only case in which an image of the page leaves the machine.
- **Before this, every capture took an image of the whole page** that no agent read. That image now belongs to this review, so an ordinary run uses less memory and time.
- **Failure.** A refusal is retried on another Claude model by the API. When no review comes, the report says so, and the grade is the measured one.
- **Cost.** We estimate US$ 0.10 to 0.25 per page. No paid call has measured it yet.

### No image in the report

The maintainer first accepted a picture of the page in the report, then preferred words to pictures ([ADR-0044](0044-a-report-for-the-owner-of-the-site.md)). ADR-0036's rule stands: no feature writes an image of the page to the disk or into a report.

## Alternatives considered

- **Only Claude judges.** It costs money, sends images out and can answer differently each time, and the tool must work without a key. Rejected.
- **A model trained on rated screenshots.** It would give a number without a reason, and need rated data that we may distribute. Rejected.
- **Design checks that fail and lower the technical grade.** A matter of taste would then count as a defect. Rejected.

## Consequences

- A page with nothing broken no longer gets a top grade for a dated look.
- A redesign made to please the criteria can score well and still be dull. The criteria say what gets in the way of a good design, not what makes one.
- Better evidence would come from people: rating the calibration sites with a panel is the way to check the scales again.
