# ADR-0026: The performance agent measures interactions, images and scrolling with what the browser reports

- **Status:** Accepted
- **Date:** 2026-12-16
- **Builds on:** [ADR-0009](0009-adaptive-scenario-planning.md) (the safe action executor), [ADR-0018](0018-capture-once-analyze-many.md) (captures), [ADR-0025](0025-adaptive-lab-runs.md) (lab runs)

## Context

Stage 8b adds three scenarios to the performance agent: how fast the page answers the safe interactions (`performance.interaction`), how much its images weigh against what they show (`performance.media-weight`), and how a feed that grows as it scrolls holds its DOM and memory (`performance.infinite-scroll`). Lighthouse covers none of them: it measures a load, not an interaction or a long scroll. The roadmap planned the `web-vitals` library for interactions.

Each scenario could open its own sessions, but every session is one more load of the target and a few more seconds. Image weight in particular is already in the captures: each image's natural and rendered size, its lazy loading, and the bytes and type of the request that fetched it.

## Decision

### 1. Image weight from captures, with no load of its own

`performance.media-weight` reads capture A on the desktop, confirmed on capture B, and the Galaxy S25 capture, which `visual` and `responsive` take anyway. Three checks:

| Check | Reports an image when |
|---|---|
| `performance.image-size` | The pixels the screen cannot show at its pixel ratio weigh 20 KB or more, estimated by area as Lighthouse does |
| `performance.image-format` | It weighs 20 KB or more and is JPEG, PNG or GIF |
| `performance.offscreen-images` | It weighs 20 KB or more, starts two screens or more down, and is not lazy-loaded |

Lighthouse reports savings from 4 KB. The tool's bar is 20 KB, because smaller savings are noise on a real page and would bury the ones that matter. An image both devices show is one finding, with both devices.

### 2. Interactions in one phone session, on a slowed CPU

- One live session on the Galaxy S25, with the CPU slowed 4 times through Chromium's DevTools protocol, as Lighthouse's mobile preset simulates.
- The session makes the same safe interactions as capture I (capture/interact.ts) and types no search, so it spends none of the run's four search terms (ADR-0011).
- The browser's Event Timing entries give each interaction's duration. The phases are measured as the `web-vitals` attribution build measures them: input delay to the first handler, processing to the last, and presentation to the next paint. The Long Animation Frames entries name the script that ran longest.
- With fewer than 50 interactions, the page's INP is its slowest interaction (web.dev), so the slowest is judged against 200 and 500 ms. When it is slow, the same control is tapped again in the same session: the finding is confirmed when it is slow again. That costs no load.
- It is a lab measure on one device and is never reported as the page's field INP.

### 3. Scrolling in one desktop session

Only when the profile finds infinite scroll:
- the session scrolls to the end of the page five times;
- after each step it measures the DOM nodes and the JavaScript heap through the DevTools protocol, after a garbage collection, so garbage the page no longer holds is not counted as growth;
- it counts the elements the page added, with a `MutationObserver`. When the page added nothing, the check is not applicable.

Two findings are possible:
- more than 3,000 nodes, still growing;
- more than 8 MB of heap growth, growing at every step.

### 4. No `web-vitals` dependency

The library reads the same two browser APIs. Reading them directly avoids a dependency and a script injected before the page loads. The tool needs interactions after the load only, which an observer started then records.

### 5. Finding IDs are unique across devices and presets

The performance agent reports the same checks on several devices and presets. Every finding now gets an ID that is unique in the agent's output, and a defect that two devices show is one finding listing both. This fixes stage 8a, where the mobile and desktop presets could give two findings the same ID.

## Alternatives considered

- **The `web-vitals` library.** It reads the same entries and would add a dependency and an injected script. Rejected.
- **INP from capture I, which already makes the interactions.** Capture I runs while other agents work, so the CPU is shared and the durations would be inflated. Rejected: the performance agent runs alone (ADR-0020).
- **`performance.memory` for the heap.** It is coarse and updates rarely. Rejected for the DevTools protocol.
- **Lighthouse's 4 KB bar for images.** It reports savings too small to act on. Rejected for 20 KB.

## Consequences

- On the fixture site, media weight adds no load. The interaction and the scroll add one load each, and together take about 20 seconds.
- Interaction and scroll need Chromium. In WebKit the check is inconclusive and says why.
- A scroll finding stays possible: one session cannot confirm it without another load.
