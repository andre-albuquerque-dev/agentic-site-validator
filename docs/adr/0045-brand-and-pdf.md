# ADR-0045: The tool has a brand and medals, and the report downloads as PDF or HTML

- **Status:** Accepted
- **Date:** 2026-12-22
- **Changes:** [ADR-0035](0035-ui-and-html-export.md) (the export was made in the page alone), [ADR-0044](0044-a-report-for-the-owner-of-the-site.md) (the colors)

## Context

The maintainer asked for a palette with a primary, a secondary and an accent color, a logo, their name at the foot of every screen and of the PDF, and a choice between HTML and PDF when the report is downloaded. They also asked for a color per grade, from a strong green to a strong red, and for medals that make a reader want to improve. Until then, the export was HTML only.

A first palette of night indigo, peach and cyan was built and dropped before release: it was aggressive to read.

## Decision

### Brand

Mist for the page, sky for whole sections and iris for what to press, with dark blue text. Measured on the pixels of the full pages, 1280 px wide: 55% mist, 28% sky and 3% iris on the home page, with white sheets and pictures in the rest; 57%, 37% and under 1% in a report. Each grade has its own color, and the letter is always written, so nobody depends on telling green from red. `DESIGN.md` has the values and the rules.

### Medals

Nine per report: two for the grades, with a metal each, one per specialist and one for progress. They are worked out from the report alone (`apps/web/src/lib/medals.ts`), change no grade and are not stored, so an old report has them too. A page with problems wins few, on purpose: a prize that everyone gets would contradict the grade beside it.

### PDF

1. The page renders the same standalone HTML as before and, for a PDF, sends it to `POST /api/pdf`.
2. The server prints it with the Chromium the tool already installs. No new dependency.
3. A foot on every page has the logo, the author and the page number.

The report quotes strangers' pages, so it is printed as data: Chromium keeps its sandbox, scripts are off, the browser is offline and every request is aborted. A test proves that nothing is loaded. The route obeys the same Host and Origin checks as the rest of the API, accepts up to 16 MB and stores nothing.

The technical details, the list of criteria and the sources are left out, and the PDF says that the HTML has them.

## Alternatives

- **The browser's own print dialog:** no server work, but the reader has to find "Save as PDF", and the result depends on their browser and its settings.
- **A PDF library in the page:** a second layout of the whole report to write and keep, and a heavy dependency.
- **Medals for using the tool,** such as a number of evaluations: easy to win, and they say nothing about the page.

## Consequences

- The PDF needs the server running, while the HTML file does not. If printing fails, the dialog says so and offers the HTML.
- Each PDF opens a browser for about a second.
