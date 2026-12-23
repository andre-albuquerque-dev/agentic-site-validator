# Design: Agentic Site Validator

The locked system for the UI in `apps/web` and the standalone HTML report. Change it on purpose; the file is the rule. Two rules never move: the app loads nothing from the network, and the exported report opens offline.

It replaced the first design, a calm instrument panel for engineers, because the reader changed: the owner of a site, who wants to know how good it is, why, and what to do first ([ADR-0044](docs/adr/0044-a-report-for-the-owner-of-the-site.md)).

## The idea: a report card

A teacher corrects with a pen. Good marks and bad ones take different inks, and the points taken go in the margin. The tool does the same to a page:

- **The answer comes in words.** The report is text: what happens to a visitor, how to fix it and, in passing, whose rule it is. It shows no image of the site, and words quoted from the page point at the place instead.
- **Ink is meaning.** Green is a good mark, red a bad one, a yellow highlighter asks a person to look, and pencil is what could not be judged. Iris is for what can be pressed.
- **The margin belongs to the grader.** Points and grades stand in the margin, on the left of a thin line; the explanation stands on the right.
- **The pen is the only flourish.** Its strokes look drawn by hand: the disc of a grade and, in the home page's illustration, loops around what is wrong. Everything else is quiet type on flat color.

## Words

The words are part of the design. Every text exists in Portuguese and in English (`apps/web/src/i18n`), and a test keeps them complete.

- Say what happens to the visitor first, then how to fix it. One small line holds the measure, its limit, the source and who usually fixes it. The tag, the selector and the request come last, in a disclosure.
- The standards guide the agents and get a short mention, never a lecture.
- Explain a problem in full once, where to start; everywhere else, its name opens the explanation.
- Name a thing by what people see. A technical term is explained where it first shows.
- Short sentences, in the active voice, to "você" or "you". No blame, and no praise the numbers do not support.
- A number comes with its unit and its limit: "4.8 s; expected up to 2.5 s".
- A claim about people or business cites its source.

## Brand

Three calm colors, each with a share of the screen ([ADR-0045](docs/adr/0045-brand-and-pdf.md)):

| Color | Hex | Share | Use |
| --- | --- | --- | --- |
| Mist | `#F7F9FD` | about 60% | The page |
| Sky | `#DFE9F8` | about 30% | The first look of the home page and whole sections |
| Iris | `#3F57D6` | up to 10% | What to press, links, medals and the home page's last call |

Text is a deep blue, `#1F2744`, never pure black. A white sheet stands over the page where the reader acts: the address window and the dialogs. `.part-desk` turns a section sky and `.last` turns it iris: the same roles take other values, so a component does not know where it stands.

**The logo** is a browser window approved by a tick that goes past its corner. `components/Logo.tsx` draws it for the screens, `public/logo.svg` and `public/favicon.svg` on an iris tile, and `engine/report/pdf.ts` at the foot of the PDF: change all four together. **The foot** of every screen and export names the author, Andre Albuquerque.

## Grades

Each grade has a color of its own, from the best to the worst, on a filled disc drawn by hand. No two share one, and no other thing on the screen uses them.

| Grade | Color | Hex |
| --- | --- | --- |
| A | Green | `#0D8541` |
| B | Lime | `#A5D63F` |
| C | Yellow | `#FFD43D` |
| D | Orange | `#FF9A47` |
| F | Red | `#D5202F` |

The letter and the score are always written, so the color is never the only sign.

## Medals

A report has nine medals, and every one is a prize for something the results already prove:

- **Design and Technical:** bronze for a C, silver for a B, gold for an A.
- **One per specialist,** in iris: won when nothing in its area took points and it finished its work.
- **Progress:** won when one grade went up since the last evaluation and the other did not go down.

A medal still to earn is an outline and says what is missing, in points or problems. What could not be evaluated earns nothing, and says so.

## Tokens

`apps/web/src/styles/tokens.css` is the source of truth. The colors:

```css
:root {
  --mist: #f7f9fd;
  --sky: #dfe9f8;
  --iris: #3f57d6;
  --paper: var(--mist);
  --desk: #e8eefa;
  --field: #ffffff;
  --ink: #1f2744;
  --ink-2: #4b5675;
  --rule: #d3dcee;
  --edge: #7583a6;
  --grade-a: #0d8541;
  --on-grade-a: #ffffff;
  --grade-b: #a5d63f;
  --on-grade-b: var(--ink);
  --grade-c: #ffd43d;
  --on-grade-c: var(--ink);
  --grade-d: #ff9a47;
  --on-grade-d: var(--ink);
  --grade-f: #d5202f;
  --on-grade-f: #ffffff;
  --grade-none: #dbe1ee;
  --good: #0a6e35;
  --red: #b81a29;
  --red-deep: #9c1220;
  --red-wash: #fdebec;
  --marker: #ffe08a;
  --on-marker: var(--ink);
  --marker-wash: #fff5d9;
  --pencil: #56607d;
  --margin: #aebdf0;
  --link: var(--iris);
  --link-deep: #2b3fae;
  --action: var(--iris);
  --action-deep: #2b3fae;
  --action-edge: var(--iris);
  --on-action: #ffffff;
  --gold: #f3b81f;
  --silver: #b9c4d6;
  --bronze: #d59361;
}
```

Text keeps at least 4.5 to 1 with what is behind it, and the edge of a control 3 to 1. A grade is never told by its color alone: the letter and the number are always there.

## Inks

A status is an ink, a shape and a word. The word is always written.

| Status | Word in Portuguese | Word in English | Ink | Shape |
| --- | --- | --- | --- | --- |
| Passed | Aprovado | Passed | green | tick |
| Failed | Reprovado | Failed | red | cross |
| Review | Conferir | To check | dark text on yellow | question mark |
| Inconclusive | Não avaliado | Not evaluated | pencil | dotted ring |
| Not applicable | Não se aplica | Does not apply | pencil | dash |

A grade takes its own color (Grades, above). Points taken are red, and what a fix gives back is green.

## Type

- **Atkinson Hyperlegible Next**, for everything. The Braille Institute drew it so that letters are hard to mistake for one another: a tool that grades legibility should be legible. One family, from 400 to 800.
- **Atkinson Hyperlegible Mono**, for code values only: selectors, requests, file names and ids.

Both ship with the app under the SIL Open Font License, and the exported report embeds them.

| Role | Size and line | Weight |
| --- | --- | --- |
| Home headline | 40 to 72 px, 1.04 | 800 |
| Page heading | 34 to 48 px, 1.1 | 800 |
| Section heading | 28 to 34 px, 1.2 | 750 |
| Heading in a section | 20/27 | 700 |
| Lead | 20/31 | 400 |
| Text | 17/27 | 400 |
| Small | 15/22 | 400 |
| Smallest | 14/20 | 400 |

Headings are plain sentences in sentence case. No label in capitals, no small label above a heading, no word of a heading in another color.

## Layout

- The container is 1120 px, with 20 px gutters on phones and 32 px from tablets up. Text runs at most 68 characters.
- Everything starts at the left. Nothing is centered but what sits inside a control.
- A section of the report has two columns: the margin, 176 px, and the sheet, with the line between them. On a phone the margin becomes a row above the text.
- Paper has square corners. A browser window (16 px), a notice (12 px) and a control (8 px) are rounded.
- One soft shadow: under the address window, on the home page.
- A list is a list and a table a table. No grid of identical cards.
- A wide table scrolls inside its own box.

## Controls

- **Primary:** iris fill, white text; the reverse on the iris call. One in the first look of a screen.
- **Secondary:** the color of the page, with a 1 px edge.
- **Quiet:** a link with an underline.
- Every control is at least 44 px high, and focus shows a 3 px ring, offset by 2 px, at once.

## Screens

1. **Home.** The question a visitor already has, and a browser window whose address bar is the field to answer it. Inside the window, an example page is being corrected. Then the reports already made, what a report tells, why it matters, how it works, who evaluates, what it is based on, and common questions.
2. **Live.** What each specialist looks at now, in plain words, and what was found so far.
3. **Report.** The cover answers first: both grades side by side, what weighs the most in each, what is already good, and where the first fixes lead. The medals come next, then four parts, from the answer to the proof: what to fix first and what it gains; the design, by the four aspects people judge a site by; the technical part, by subject, by screen and by problem; how the page was evaluated and on what basis. Every criterion, the sources and the technical record close it, folded.

Every region that loads data has its loading, empty, error and full states, and each says what to do next.

## Motion

One moment: on the home page, the pen corrects the example once, in under two seconds. With reduced motion, it is already corrected. Opening, expanding and confirming answer at once, in 120 ms.

## It obeys its own criteria

The tool validates its own report page in the end-to-end tests, and both grades must be A or B. So the text never goes below 14 px, the lines stay short, one button stands out, and the palette keeps to its inks because the design agent says so, not only this file.

## Exports

The download asks for a format, in a dialog with one line about each.

- **HTML** renders the report's own components, with these stylesheets and fonts inside one file that loads nothing.
- **PDF** is that same file, printed. The page is white and the bar with the logo is sky. Every explanation shows, the technical details stay in the HTML, headings stay with their text, and each page has the logo, the author and its number at the foot.
