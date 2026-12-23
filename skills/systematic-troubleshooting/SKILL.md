---
name: systematic-troubleshooting
description: A disciplined loop for steps that fail or results that surprise - classify the failure, rank falsifiable hypotheses, change one thing per attempt, trace the root cause backwards and know when to stop. Use when a probe fails, a page does not behave as expected, a retry is considered, or an agent asks the lead for help.
license: Proprietary (see LICENSE)
metadata:
  author: agentic-site-validator
  version: "1.0"
---

# Systematic troubleshooting

No verdict without investigation. When something fails or surprises you, find out why before retrying, reporting or giving up.

## 1. Classify the failure

| Class | Signals | Examples |
|---|---|---|
| Tool | An error in the tool's own code or browser | A probe threw; the context closed; a screenshot exceeded its cap |
| Environment | Outside the site's code | DNS failure, HTTP 429, a bot challenge, a geographic block, a third-party outage |
| Readiness | The page was not ready yet | Lazy content, client rendering, hydration replacing elements |
| Page | A real defect | A first-party API returns 500; first-party code throws |
| Scenario | The scenario does not fit this page | Carousel controls that work differently from the expected pattern |

Only the "page" class produces findings. The others produce retries, directives or coverage notes.

## 2. Hypotheses before attempts

Write two or three ranked hypotheses, each with the prediction that would falsify it: "If the consent banner intercepts the click, the click succeeds after the banner is hidden." Test the cheapest one that tells them apart.

## 3. Common causes

| Symptom | Likely cause | Next attempt |
|---|---|---|
| A click is intercepted | Consent banner, newsletter dialog, chat widget, sticky header | Handle the banner as `privacy-guard` says; close dialogs with their own control; scroll the target to the center |
| An element disappears or goes stale | Re-render or hydration | Wait for DOM stability, then locate it again |
| The network never goes quiet | Analytics beacons, long polling, WebSockets, video | Stop waiting for the network; rely on DOM stability and the element itself. Playwright discourages `networkidle` for this reason |
| Content is missing | Lazy loading, infinite scroll, client rendering | Scroll in steps and wait for the element |
| Each load differs | A/B tests, rotating content, location-based content | Compare structure, not content, and note the variation |
| A challenge page or HTTP 403 | Bot protection | Stop. Report blocked |
| HTTP 429 | Rate limiting | Stop. Never retry quickly |
| Works in Chromium, fails in WebKit | An engine difference or a limit of emulation | Report with the engine named, and state the emulation limit |

## 4. Retry discipline

- Each attempt changes exactly one thing: the next readiness rung, a fresh context, another viewport, a longer wait within the budget.
- Never repeat an attempt in the same way.
- Back off exponentially with jitter between attempts.
- After repeated failures of the same kind, stop and send `agent.help`.

## 5. Trace backwards

From the symptom to its source: what is visible, then the DOM, then the console, then the request, then the server's status. Use the board. Stop at the earliest cause the evidence shows, and label anything before it as likely.

## 6. Know when to stop

- When three different attempts have failed, question the scenario's fit for this page before trying a fourth.
- When hypotheses or budget run out, return `inconclusive` with what you tried. An honest `inconclusive` is a valid result; a guessed verdict is not.

## 7. Record it

Every attempt is a step: the symptom, the hypothesis, what changed, and the outcome.

## References

- [Systematic debugging](https://github.com/obra/superpowers/tree/522986dabe61efd8bee711a6ffe30df679cf6195/skills/systematic-debugging) (obra/superpowers, MIT): root cause before action, one hypothesis at a time, and questioning the approach after three failed fixes.
- [Diagnosing bugs](https://github.com/mattpocock/skills/tree/dc4eb4d7e5e8c7a6720fb10d7823984ad11b49bf/skills/engineering/diagnosing-bugs) (mattpocock/skills, MIT): ranked, falsifiable hypotheses.
- [Playwright test healer agent](https://github.com/microsoft/playwright/tree/dcbcc870499b8c4f05da35d9a52cc9c930cc5b7a/packages/playwright/src/agents) (Apache-2.0): failure causes in browser automation (selectors, timing, data, application changes), and never waiting for `networkidle`.
- [Playwright actionability checks](https://playwright.dev/docs/actionability) and [`page.waitForLoadState`](https://playwright.dev/docs/api/class-page#page-wait-for-load-state).
