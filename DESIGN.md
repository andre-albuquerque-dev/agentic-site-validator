# Design: Agentic Site Validator

The locked system for the UI in `apps/web` and the standalone HTML report. It comes from the results-model mockup (the live run and the final report), adapted to two rules: the app loads nothing from the network, and the exported report opens offline. Change it on purpose; the file is the rule.

## System

- Genre: modern-minimal, a developer tool.
- Shape: app screens. There are three: start and history, the live run (a test status report) and the final report (a test completion report, ISO/IEC/IEEE 29119-3).
- Theme: custom, "calm instrument panel, evidence first, no decoration".
- Shell: a dark top bar with the product name, the run in context and its actions. There is no sidebar, since the app has only three destinations.

## Tokens

`apps/web/src/styles/tokens.css` is the source of truth. The roles:

```css
:root {
  --color-paper: #f4f5f7;   --color-surface: #ffffff;  --color-surface-2: #f7f8fa;
  --color-ink: #12151a;     --color-ink-2: #3b4350;    --color-muted: #4a5260;
  --color-rule: #e1e4e9;    --color-rule-2: #e9ebef;   --color-track: #e9ebef;
  --color-bar: #12151a;     --color-bar-ink: #f4f5f7;  --color-bar-muted: #b4bcc9;  --color-bar-rule: #434b5b;
  --color-accent: #1f4fb8;  --color-accent-ink: #ffffff; --color-bar-accent: #86b4ff; --color-focus: #1f4fb8;
  --font-body: Inter, system-ui, -apple-system, "Segoe UI", Roboto, sans-serif;
  --font-mono: "JetBrains Mono", ui-monospace, "Cascadia Mono", Consolas, monospace;
  --radius-card: 12px; --radius-control: 8px; --radius-chip: 999px; --radius-tag: 6px;
}
```

Fonts come from the system. Inter and JetBrains Mono are used where they are installed; nothing is downloaded.

## Status

Each status is a colour pair and a shape. The shape keeps it readable in greyscale and for colour-blind readers. The text is always written out as well.

| Status | Background | Text | Bar | Shape |
| --- | --- | --- | --- | --- |
| Passed | `#e2f2f7` | `#13596f` | `#1e7a96` | tick |
| Failed | `#fce9dd` | `#983210` | `#c2521f` | cross |
| Review | `#faf0d2` | `#6f4e00` | `#b08300` | exclamation |
| Inconclusive | `#eceef2` | `#454d5b` | `#5c6472` | dotted ring |
| Not applicable | `#f0f1f4` | `#545c6a` | `#b9bec8` | dash |
| Running | `#e5edfc` | `#1f4fb8` | `#1f4fb8` | open ring |
| Waiting | `#f0f1f4` | `#545c6a` | none | ring |

Failed and passed differ in lightness as well as hue: blue against orange, never red against green.

## Grade and scoring

The report shows how the grade comes out, top down ([ADR-0037](docs/adr/0037-real-site-audit-and-rubric-per-check.md)):

- **Scale:** the bands F, D, C, B and A side by side, each as wide as its range of scores, with the score as a marker. F, D and C use the failed and review pairs; B and A use the passed pair. The current band has a 2px ink outline, so it reads without colour.
- **Parts:** one row per area with its score, its weight and a bar as wide as its share of the weight, filled to its score. The rows add up to the score.
- **Ledger:** each area card lists 100, then one line per failed check with the points it took, then the score. Points taken use the failed ink. Checks for review are listed apart, with no points.

On phones the parts table stacks, one block per area.

## Type

The body is 14px for dense screens, with tables and lists at 13px. Labels are 12px in sentence case, never in capitals. Headings use one weight, 600:

- the page heading is 26/32 at weight 700;
- sections are 17/24;
- cards are 16/22.

Mono is for code values only: selectors, requests, file names and IDs.

## Controls

- **Primary:** accent fill, `--radius-control`, 40px high with a 44px hit area.
- **Secondary:** a 1px outline with the same radius and height.
- **Focus:** a 2px `--color-focus` outline, offset by 2px. It appears instantly.

## Layout

- The container is capped at 1360px and centred, with 32px gutters (16px on phones).
- Cards are white on the paper ground, with a 1px rule and `--radius-card`. A card never sits inside another card.
- Tables come before cards. A wide table scrolls inside its own box.
- The device matrix shows one column per device and one row per check.

## States

Every region that loads data has four states:

- **Loading:** a skeleton in the region's shape.
- **Empty:** what belongs here, and the action that fills it.
- **Error:** what broke, and what to do about it.
- **Full.**

## Motion

Still. The only motion is the running chip's ring, which stops under `prefers-reduced-motion`. Changes of state use 120ms transitions of colour and opacity only.

## Exports

`tokens.css` in this project. The HTML report export inlines the same stylesheets.
