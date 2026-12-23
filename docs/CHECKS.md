# Check catalog

A check is one verifiable rule: what is verified, against which oracle, and how the result is judged. A [scenario](SCENARIOS.md) says how an agent exercises the page; its checks say what that exercise verifies. The decision behind this design is [ADR-0019](adr/0019-check-catalog-and-results-model.md).

The catalog lives in `packages/engine/src/checks/catalog.ts`. A test keeps this page and the code in sync, so a check that is added, removed or changed in one place fails the build until the other matches. Each agent's stage (5 to 8) adds its checks, each with a fixture page that passes it and one that fails it.

## Oracles

| Kind | Decides by | Can fail a check |
|---|---|---|
| `standard` | A published rule, cited at its source, such as a WCAG success criterion, an RFC section or the Core Web Vitals thresholds | Yes |
| `consistency` | The page against itself, its own claims or what comparable sites do | Yes |
| `heuristic` | A named rule of thumb | No: a heuristic can be wrong, so its checks report `review`, never `failed` |

## Statuses

| Status | Meaning | Counts as |
|---|---|---|
| `passed` | The oracle was applied, and the page met it | Passed |
| `failed` | The page broke a `standard` or `consistency` oracle; the result cites the findings that explain it | Failed |
| `review` | A measurement in the band between pass and fail, or a heuristic flag: a person decides | Neither |
| `inconclusive` | The check could not be applied: a blocked capture, a budget that ran out, a limit of emulation. Always with the reason | Excluded |
| `not-applicable` | The profile shows the check does not apply. Always with the reason | Excluded, but listed |

An agent's status derives from its checks: a `failed` or `review` check, or any finding, means `issues`; when every applicable check is `inconclusive`, the agent is `inconclusive`; otherwise it `passed`.

## Thresholds

A measured check states its limits. `≤ 2500 ms; review ≤ 4000 ms` means a value up to 2500 ms passes, up to 4000 ms goes to review, and above it fails. A check without a review band passes or fails.

## Results

Each check yields one result per device it runs on, published as `check.result` while the run goes. A result carries:

- the status, and the reason for `inconclusive` and `not-applicable`;
- the measurements, with their units and the device and capture each came from;
- the IDs of the findings that explain a `failed` or `review` result;
- the confidence, which follows reproduction;
- a fingerprint: a stable hash of the check, the device and the normalized evidence (URLs without their query, selectors), so a later run can tell what is new, what was fixed and what still fails.

Groups below follow the agents. Quality names the ISO/IEC 25010:2023 characteristic and subcharacteristic the check informs.

## Visual

Each check runs on all eight devices and reports one result per device. A broken image is one the browser finished without a natural size; tracking pixels, hidden images and slides out of view do not count, and a request the egress proxy refused is the tool's doing, not the page's. Text is read outside code, form fields and editable areas. A rendering bug or an error phrase inside a long paragraph is content about it, not a defect, and on documentation pages only encoding errors and placeholders count. An error page's message is its content, so `visual.no-error-messages` does not apply to one. Cut text is a heuristic: an ellipsis, a line clamp, visually hidden text, a carousel or an expand control beside it cut on purpose. Prices are the elements the markup names as prices (schema.org `price`, or a class with the word), each with one amount; the decimal separator expected is the one Unicode CLDR gives the document's language. Text contrast (WCAG 2.2 1.4.3) and text alternatives (1.1.1) are judged by the `dom` agent with axe-core (`dom.automated-accessibility`), on the desktop load.

The interactive checks run in a live session on the desktop, through the safe action executor. Each opens what the page's own controls open, one state at a time: every slide a carousel's next control reaches until a slide shows again, every tab and closed accordion section, up to three dialogs, and each search term. Each state is read as a capture reads the page, without scrolling, since scrolling would close it, and judged with the image, rendering and error message rules of `visual.core`. A defect belongs to the first state that showed it: the page before, or an earlier state left open, keeps its own. Cut text and covered controls are not judged in a state, because an open panel or dialog covers and cuts what is behind it on purpose. A dialog that is fixed in place fails when it passes the viewport by more than 1 px; Escape must close it, and when only its close button does, the result is `minor`, or `major` when nothing closes it. Search types the two terms on the desktop and the term that matches nothing on one phone (Galaxy S25), within the run's four (ADR-0011); a defect both show is confirmed, each having seen it on its own load. The other states are confirmed by replaying their scenarios on a fresh load.

| Check | Verifies | Oracle | Quality | Threshold | Severity | Devices | Scenario |
|---|---|---|---|---|---|---|---|
| `visual.images-load` | Every image the page shows loads and decodes | consistency | Reliability: faultlessness | none | major | all | `visual.core` |
| `visual.text-renders` | Visible text shows its values and characters, not code, keys or placeholders | consistency | Functional suitability: functional correctness | none | major | all | `visual.core` |
| `visual.no-error-messages` | The page shows no error message in place of its content | consistency | Reliability: faultlessness | none | major | all | `visual.core` |
| `visual.text-not-clipped` | No container cuts its text without an ellipsis or a way to show the rest | heuristic | Interaction capability: self-descriptiveness | none | minor | all | `visual.core` |
| `visual.controls-uncovered` | No unrelated element covers the center of a control | consistency | Interaction capability: operability | none | minor | all | `visual.core` |
| `visual.lazy-media-loads` | Images that load late have loaded once the page is scrolled through | consistency | Functional suitability: functional completeness | none | major | all | `visual.lazy-media` |
| `visual.prices-render` | Every price shows an amount, and a sale's old price is higher than its new one | consistency | Functional suitability: functional correctness | none | major | all | `visual.price-rendering` |
| `visual.price-format` | Prices are written the way the page's language writes money | heuristic | Interaction capability: inclusivity | none | minor | all | `visual.price-rendering` |
| `visual.carousel-slides` | Every slide a carousel's own controls reach shows its images and text without defects | consistency | Reliability: faultlessness | none | major | desktop | `visual.carousel` |
| `visual.panels-render` | Every tab and accordion panel opens with content and without defects | consistency | Functional suitability: functional completeness | none | major | desktop | `visual.tabs-accordions` |
| `visual.dialogs-fit` | Each dialog opens with content, within the viewport and without defects | consistency | Interaction capability: operability | none | major | desktop | `visual.dialogs` |
| `visual.dialogs-close` | Each dialog closes with Escape | standard: [WAI-ARIA APG Dialog (Modal) Pattern](https://www.w3.org/WAI/ARIA/apg/patterns/dialog-modal/) | Interaction capability: operability | none | minor | desktop | `visual.dialogs` |
| `visual.search-renders` | What typing a search term shows renders without defects, and the page does not scroll sideways | consistency | Reliability: faultlessness | none | major | all | `visual.search` |

### Design

These 22 criteria judge how the page looks, not whether it works, and they build the design grade ([ADR-0043](adr/0043-design-grade-and-review.md)). They follow the four facets people tell apart when they judge the looks of a website ([Moshagen and Thielsch, 2010](https://www.uni-muenster.de/OWMS/uploads/drafts_thielsch/pdf/moshagen_2010.pdf)): simplicity, variety, color and craft. All are heuristics that inform interaction capability, user engagement, so none can fail a page or touch the technical grade.

Each is measured on the 24-inch desktop and on the Galaxy S25 (the `showcase` devices) in the `visual.design` scenario, on the first screen or on the whole page, as the measure says. A value at the first end of its scale or better earns 100 points, one at the second end or worse earns 0, and one in between earns its share. A criterion with 80 points or more is `passed`, one with fewer is `review`, and one the page gives nothing to measure, such as image sharpness on a page without images, is `not-applicable`. `major` and `minor` are the weight of the criterion in the grade, not the severity of a defect.

| Check | Verifies | Facet | Measure | 100 to 0 points | Weight | Source |
|---|---|---|---|---|---|---|
| `visual.density` | The first two screens hold no more texts than a visitor can take in | simplicity | texts in the first two screens (`textBlocks`) | 30 to 120; phone 20 to 80 | major | [Reinecke et al., CHI 2013, visual complexity](https://kgajos.seas.harvard.edu/papers/reinecke13aesthetics.pdf) |
| `visual.clutter` | The first screen leaves the eye room to rest | simplicity | contours in the first screen (`contours`) | 9% to 25%; phone 14% to 35% | major | [Aalto Interface Metrics, contour density](https://interfacemetrics.aalto.fi/) |
| `visual.ads` | Ads leave the first two screens to the content | simplicity | ads in the first two screens (`adSpace`) | 2% to 30% | major | [Better Ads Standards, Ad density higher than 30%](https://www.betterads.org/mobile-ad-density-higher-than-30/) |
| `visual.spacing` | Texts keep enough space between them to read as separate things | simplicity | texts too close to another (`crowdedText`) | 15% to 70%; phone 35% to 80% | minor | [Laws of UX, Law of Proximity](https://lawsofux.com/law-of-proximity/) |
| `visual.alignment` | Most of the text starts at a common left edge instead of being centered or justified | simplicity | text centered or justified (`centeredText`) | 40% to 100% | minor | [U.S. Web Design System, Typography](https://designsystem.digital.gov/components/typography/) |
| `visual.line-length` | Paragraphs keep their lines short enough to follow | simplicity | paragraphs with lines over 85 characters (`longLines`) | 25% to 100% | minor | [WCAG 2.2, 1.4.8 Visual Presentation](https://www.w3.org/TR/WCAG22/#visual-presentation) |
| `visual.hierarchy` | A title clearly larger than the text says where to look first | variety | largest text over the body text (`typeScale`) | 3 x to 1.5 x; phone 2 x to 1 x | minor | [Nielsen Norman Group, Visual Hierarchy in UX](https://www.nngroup.com/articles/visual-hierarchy-ux-definition/) |
| `visual.imagery` | The first screen has a picture or an illustration with presence | variety | largest picture of the first screen (`imagery`) | 20% to 5%; phone 20% to 0% | minor | [Moshagen and Thielsch, 2010, VisAWI](https://www.uni-muenster.de/OWMS/uploads/drafts_thielsch/pdf/moshagen_2010.pdf) |
| `visual.main-action` | A button stands out and says what to do next | variety | buttons that stand out (`mainActions`) | 1 to 0 | minor | [GOV.UK Design System, Button](https://design-system.service.gov.uk/components/button/) |
| `visual.palette` | Text and surfaces share a palette of few hues | color | hues in use (`hues`) | 2 to 7 | minor | [Nielsen Norman Group, Using Color to Enhance Your Design](https://www.nngroup.com/articles/color-enhance-design/) |
| `visual.link-color` | Links wear the site's own colors, not the browser's default blue and purple | color | links in the browser's colors (`defaultLinks`) | 2% to 60% | major | [HTML Living Standard, 15 Rendering](https://html.spec.whatwg.org/multipage/rendering.html) |
| `visual.legibility` | Text stands out from the color behind it | color | text hard to tell from its background (`faintText`) | 5% to 50% | minor | [WCAG 2.2, 1.4.3 Contrast (Minimum)](https://www.w3.org/TR/WCAG22/#contrast-minimum) |
| `visual.text-size` | Most of the text reads without effort, at 14 px or more as it shows on the screen | craft | text under 14 px (`smallText`) | 35% to 100% | major | [U.S. Web Design System, Typography](https://designsystem.digital.gov/components/typography/) |
| `visual.line-height` | Paragraphs leave air between their lines | craft | line height of paragraphs (`lineHeight`) | 1.35 x to 1.1 x | minor | [U.S. Web Design System, Typography](https://designsystem.digital.gov/components/typography/) |
| `visual.typeface` | The page chooses its typeface instead of showing the one a browser falls back to | craft | text in the browser's font (`defaultFont`) | 5% to 80% | major | [HTML Living Standard, 15 Rendering](https://html.spec.whatwg.org/multipage/rendering.html) |
| `visual.font-families` | Few typefaces share the page | craft | typefaces in use (`fontFamilies`) | 4 to 9 | minor | [Practical Typography, Mixing fonts](https://practicaltypography.com/mixing-fonts.html) |
| `visual.control-size` | Fields and buttons are tall enough to aim at and to look finished | craft | usual height of fields and buttons (`controlHeight`) | 30 px to 12 px; phone 30 px to 8 px | major | [WCAG 2.2, 2.5.8 Target Size (Minimum)](https://www.w3.org/TR/WCAG22/#target-size-minimum) |
| `visual.control-style` | Fields and buttons follow the site's look, not the browser's default one | craft | fields and buttons in the browser's style (`plainControls`) | 0% to 80% | major | [HTML Living Standard, 15 Rendering](https://html.spec.whatwg.org/multipage/rendering.html) |
| `visual.image-sharpness` | Images have enough pixels for the size they show at | craft | images enlarged past their pixels (`blurredImages`) | 5% to 60% | minor | rule of thumb |
| `visual.image-proportions` | Images keep their proportions | craft | images stretched or squeezed (`stretchedImages`) | 5% to 50% | major | [Lighthouse, Displays images with incorrect aspect ratio](https://developer.chrome.com/docs/lighthouse/best-practices/image-aspect-ratio) |
| `visual.current-markup` | The look comes from current CSS, not from elements and attributes HTML has retired | craft | obsolete elements and attributes (`obsoleteMarkup`) | 2 to 60 | minor | [HTML Living Standard, 16 Obsolete features](https://html.spec.whatwg.org/multipage/obsolete.html) |
| `visual.layout-tables` | No table lays the page out | craft | first screen laid out by a table (`tableLayout`) | 5% to 50% | minor | [HTML Living Standard, 4.9.1 The table element](https://html.spec.whatwg.org/multipage/tables.html#the-table-element) |

## Responsive

Each check runs on every device in its scope, and reports one result per device: overflow on all eight, the rest on the phones and the tablet, where the viewport meta tag and touch apply. A difference of 1 px between the document's width and the viewport's is subpixel rounding at a fractional pixel ratio, not an overflow. An overflow names the element where it starts and its likely cause, read from computed styles (`css-rendering-failures`). Touch targets follow WCAG 2.2 SC 2.5.8 with its exceptions for spacing, links inside sentences and controls the browser draws; the exception for an equivalent control elsewhere on the page cannot be read from the layout, so a finding says what to check. No WCAG rule sets a minimum text size, so legibility is a heuristic: the rule Lighthouse applied until version 13 removed it. Sizes are as they show on the screen: a page without a mobile viewport is shrunk to fit a phone, and its text with it. Emulation is not a device: browser toolbars and the operating system are not reproduced.

Navigation parity runs on one phone of each engine (Galaxy S25 and iPhone 17): the desktop navigation's destinations, read from links in `nav`, a navigation landmark or the header, are compared by path with those the phone shows, at load or once the menu toggle is open. When the executor cannot open the toggle, as with one that does not say whether it is expanded, the destinations behind it are unknown and the check is inconclusive. Landscape turns the loaded page on those phones and the tablet, as a visitor turns the device: the viewport's sides swap, the orientation media queries follow, and the layout is read again. What a real device does as it turns, such as resizing its browser toolbars, is not reproduced.

| Check | Verifies | Oracle | Quality | Threshold | Severity | Devices | Scenario |
|---|---|---|---|---|---|---|---|
| `responsive.no-horizontal-scroll` | The page does not scroll sideways at the device width | standard: [WCAG 2.2 1.4.10](https://www.w3.org/TR/WCAG22/#reflow) | Flexibility: adaptability | horizontal overflow ≤ 0 px | major | all | `responsive.core` |
| `responsive.sticky-coverage` | Fixed and sticky elements leave most of a phone's viewport to the content | heuristic | Interaction capability: operability | viewport covered ≤ 30 % | minor | mobile | `responsive.sticky-coverage` |
| `responsive.viewport-meta` | The page tells phones to lay it out at the device width | heuristic | Flexibility: adaptability | none | major | mobile | `responsive.core` |
| `responsive.zoom-allowed` | Visitors can zoom the page to 200% | standard: [WCAG 2.2 1.4.4](https://www.w3.org/TR/WCAG22/#resize-text) | Interaction capability: user assistance | none | major | mobile | `responsive.core` |
| `responsive.touch-targets` | Touch targets are at least 24 × 24 CSS px, or far enough from others that a tap cannot miss | standard: [WCAG 2.2 2.5.8](https://www.w3.org/TR/WCAG22/#target-size-minimum) | Interaction capability: user assistance | targets too small ≤ 0 count | minor | mobile | `responsive.core` |
| `responsive.legible-text` | Most of the visible text is at least 12 px on phones | heuristic | Interaction capability: user assistance | text below 12 px ≤ 40 % | minor | mobile | `responsive.core` |
| `responsive.navigation-parity` | On phones, the navigation reaches every destination the desktop navigation offers | consistency | Functional suitability: functional completeness | desktop destinations reached ≥ 100 % | major | mobile | `responsive.mobile-navigation` |
| `responsive.landscape-fits` | Turned to landscape, the page does not scroll sideways | consistency | Flexibility: adaptability | horizontal overflow ≤ 0 px | major | mobile | `responsive.orientation` |

## DOM

The DOM checks read capture A, the desktop page load the agent shares with `console` and `network`, and confirm on capture B, the reload: a locator found on both survives one. For each shown interactive element the capture keeps the best Playwright locator, in the order of `testability-selectors` (role and name, the same within its landmark or its list item's test ID, label, placeholder, test ID, title, a stable id), and keeps it only if Playwright's own engine finds exactly that element with it. A name that holds a price, a date or a count finds the element today and breaks with the content, so it is not resilient. An element the capture's approximation of the accessible name calls unnamed fails `dom.accessible-names` only if Playwright's ARIA snapshot also shows a control of that role without a name. A duplicate id is `major` when a label, an ARIA attribute or a link points at it, and `minor` otherwise. With `dom.repeated-items` planned, the controls of a list without a test ID are left to it: one test ID for the list fixes them all. Links to `#top` and hash routes such as `#/cart` are not fragments. Every suggestion is a Playwright locator the report can be checked by: it is the code the capture ran. `dom.automated-accessibility` runs axe-core 4.14 on captures A and B, the rules of WCAG 2.0, 2.1 and 2.2 at levels A and AA only, never its best practices. Rules other checks judge are off, so a defect is reported once: the title, the language and the names of controls (`dom`), and target size (`responsive`, on the phones). Each failed rule is one finding, `major` when axe rates it critical or serious and `minor` otherwise. What axe cannot decide is counted for manual review and is never a finding, and a pass means no automated failure: automated rules find only part of the barriers. `dom.share-preview` judges only what breaks a share preview, a missing `og:image` or one with a relative URL; a missing `og:title` is not reported, since platforms fall back to the page title. `dom.server-rendered` compares the text in the HTML the server sent, read from the response the capture already has, with the text the page shows: below 25 % goes to review, since crawlers that run no script, as most AI crawlers, see only the first. It does not apply to a page that shows fewer than 300 characters. `robots.txt` is not read: it would take a request of its own, and blocking an AI crawler is the owner's choice, not a defect.

Forms are read on the same load, by their markup only: a field's value is never read, nothing is typed into it and no form is sent (`forms-audit`). A field with no name at all is `dom.accessible-names`' defect; `dom.visible-labels` reports one named only by a placeholder or a title. `dom.input-purpose` tells what a field asks for by its type, then by the words of its `name`, `id` and label, so it reports for review, never as a failure: a field may ask for someone else's email. An `autocomplete="off"` is taken as the owner's choice. Dynamic content and search read capture I, where the safe interactions of `console`'s smoke test already ran, and confirm on capture R, the interactions replayed: the agent opens no session and types no term of its own. Before the first control the capture marks what shows; after each control opens something, and while the term is in the search field, it reads the interactive elements that showed for the first time, with their locators, within 2 s of reading in all. A menu that Escape closes is read while it is open. `dom.search-suggestions` applies when suggestions showed: as interactive elements, or as the list the field's `aria-controls` names.

| Check | Verifies | Oracle | Quality | Threshold | Severity | Devices | Scenario |
|---|---|---|---|---|---|---|---|
| `dom.page-language` | The document declares its language with a valid tag | standard: [WCAG 2.2 3.1.1](https://www.w3.org/TR/WCAG22/#language-of-page) | Interaction capability: user assistance | none | major | desktop | `dom.seo` |
| `dom.page-title` | The document has a title that is not empty | standard: [WCAG 2.2 2.4.2](https://www.w3.org/TR/WCAG22/#page-titled) | Interaction capability: self-descriptiveness | none | major | desktop | `dom.seo` |
| `dom.heading-outline` | The headings start at one level-1 heading and never skip a level going down | heuristic | Interaction capability: operability | none | minor | desktop | `dom.seo` |
| `dom.structured-data` | Every JSON-LD block parses as JSON | standard: [JSON-LD 1.1 9. JSON-LD Grammar](https://www.w3.org/TR/json-ld11/#json-ld-grammar) | Compatibility: interoperability | none | minor | desktop | `dom.seo` |
| `dom.search-metadata` | The page lets search engines index it, describes itself and names one canonical URL and valid language alternates | heuristic | Compatibility: interoperability | none | minor | desktop | `dom.seo` |
| `dom.accessible-names` | Every shown button, link and form field has an accessible name | standard: [WCAG 2.2 4.1.2](https://www.w3.org/TR/WCAG22/#name-role-value) | Interaction capability: inclusivity | none | major | desktop | `dom.core` |
| `dom.unique-ids` | No two elements share an id | standard: [HTML Living Standard The id attribute](https://html.spec.whatwg.org/multipage/dom.html#the-id-attribute) | Maintainability: testability | none | major | desktop | `dom.core` |
| `dom.testable-locators` | Every shown interactive element can be found by a locator that is unique and does not depend on position, generated values or changing content | heuristic | Maintainability: testability | resilient locators ≥ 100 % | info | desktop | `dom.core` |
| `dom.repeated-items` | The items of a repeated list share one test ID, so tests can pick an item by its content | heuristic | Maintainability: testability | none | info | desktop | `dom.repeated-items` |
| `dom.fragment-targets` | Every link to a part of the page points to an element that exists | standard: [HTML Living Standard Scrolling to a fragment](https://html.spec.whatwg.org/multipage/browsing-the-web.html#scrolling-to-a-fragment) | Functional suitability: functional correctness | none | minor | desktop | `dom.in-page-links` |
| `dom.automated-accessibility` | axe-core finds no failure of a WCAG 2.2 level A or AA success criterion that the dom agent's other checks do not judge | standard: [WCAG 2.2 Levels A and AA](https://www.w3.org/TR/WCAG22/) | Interaction capability: inclusivity | none | major | desktop | `dom.core` |
| `dom.share-preview` | A shared link to the page shows a preview image, given by an absolute URL | heuristic | Interaction capability: appropriateness recognizability | none | minor | desktop | `dom.seo` |
| `dom.server-rendered` | The page's text is in the HTML the server sends, not only in what scripts build afterwards | heuristic | Compatibility: interoperability | text in the server's HTML ≥ 25 % | minor | desktop | `dom.seo` |
| `dom.visible-labels` | Every shown form field has a label, not only a placeholder or a tooltip | heuristic | Interaction capability: self-descriptiveness | none | minor | desktop | `dom.forms` |
| `dom.required-fields` | A field its label marks as required is required in its markup too | standard: [WCAG 2.2 1.3.1](https://www.w3.org/TR/WCAG22/#info-and-relationships) | Interaction capability: inclusivity | none | minor | desktop | `dom.forms` |
| `dom.input-purpose` | A field that asks for an email, a phone, a name or an address says so with its type and autocomplete | heuristic | Interaction capability: operability | none | minor | desktop | `dom.forms` |
| `dom.dynamic-locators` | The controls that show only after a menu, tab, accordion or search opens can be found by a resilient locator | heuristic | Maintainability: testability | none | info | desktop | `dom.dynamic-content` |
| `dom.search-suggestions` | A search field that shows suggestions as the person types tells assistive technology they are there | standard: [WAI-ARIA APG Combobox Pattern](https://www.w3.org/WAI/ARIA/apg/patterns/combobox/) | Interaction capability: inclusivity | none | major | desktop | `dom.search` |

## Console

| Check | Verifies | Oracle | Quality | Threshold | Severity | Devices | Scenario |
|---|---|---|---|---|---|---|---|
| `console.no-errors` | The page loads without first-party uncaught exceptions or console errors | consistency | Reliability: faultlessness | errors ≤ 0 count | major | desktop | `console.core` |
| `console.no-interaction-errors` | Using the page controls raises no new uncaught exceptions or console errors | consistency | Reliability: faultlessness | errors ≤ 0 count | major | desktop | `console.interaction-smoke` |
| `console.no-journey-errors` | The journeys the lead composed for this page raise no uncaught exceptions or console errors | consistency | Reliability: faultlessness | errors ≤ 0 count | major | desktop | `console.proposed-journeys` |
| `console.no-hydration-errors` | The page hydrates without mismatches between the server HTML and the client render | consistency | Reliability: faultlessness | hydration errors ≤ 0 count | major | desktop | `console.hydration` |
| `console.third-party-errors` | Third-party scripts load without logging errors | heuristic | Compatibility: interoperability | third-party errors ≤ 0 count | minor | desktop | `console.third-party` |

## Network

A loopback target such as `http://127.0.0.1` is a secure context, so `network.https` does not apply to it; HSTS and mixed content are judged on HTTPS pages only. A request the safety policy blocked, or the page cancelled itself, is never a failure. The privacy checks are heuristics: signals for review against the ANPD's cookie guide, never a legal assessment. Third parties are named and classified with the [Third Party Web](https://github.com/patrickhulce/third-party-web) dataset, the one Lighthouse uses.

| Check | Verifies | Oracle | Quality | Threshold | Severity | Devices | Scenario |
|---|---|---|---|---|---|---|---|
| `network.no-failed-requests` | The page's own requests do not end in a client or server error | standard: [RFC 9110 15](https://www.rfc-editor.org/rfc/rfc9110#section-15) | Reliability: faultlessness | failed first-party requests ≤ 0 count | major | desktop | `network.core` |
| `network.requests-complete` | Every request the page makes reaches a server and gets an answer | consistency | Reliability: availability | failed connections ≤ 0 count | major | desktop | `network.core` |
| `network.no-mixed-content` | An HTTPS page loads nothing over plain HTTP | standard: [W3C Mixed Content 3](https://www.w3.org/TR/mixed-content/#categories) | Security: integrity | insecure subresources ≤ 0 count | major | desktop | `network.core` |
| `network.text-compression` | Text responses over 1 KB travel compressed | heuristic | Performance efficiency: resource utilization | uncompressed text responses ≤ 0 count | minor | desktop | `network.core` |
| `network.cache-policy` | Content-hashed files are cached for at least a day, and the HTML document is revalidated | heuristic | Performance efficiency: resource utilization | weak cache policies ≤ 0 count | minor | desktop | `network.core` |
| `network.ttfb` | The server starts answering the page quickly | heuristic | Performance efficiency: time behaviour | TTFB ≤ 800 ms | minor | desktop | `network.core` |
| `network.https` | The page is served over HTTPS | standard: [OWASP ASVS 5.0 12.2.1](https://github.com/OWASP/ASVS/blob/v5.0.0_release/5.0/en/0x21-V12-Secure-Communication.md) | Security: confidentiality | none | major | desktop | `network.security-headers` |
| `network.security-headers` | The page sends the recommended security headers with sound values | standard: [OWASP Secure Headers Project headers to add](https://github.com/OWASP/secure-headers-project/blob/3d1eecd0658159f73716afdbf346c86f4214cbcc/ci/headers_add.json) | Security: integrity | missing or weak headers ≤ 0 count | minor | desktop | `network.security-headers` |
| `network.no-version-disclosure` | No response header reveals a software version | standard: [OWASP Secure Headers Project headers to remove](https://github.com/OWASP/secure-headers-project/blob/3d1eecd0658159f73716afdbf346c86f4214cbcc/ci/headers_remove.json) | Security: confidentiality | headers revealing a version ≤ 0 count | minor | desktop | `network.security-headers` |
| `network.redirect-chain` | The page is reached in at most two redirects, never through plain HTTP after HTTPS | heuristic | Performance efficiency: time behaviour | redirects ≤ 2 count | minor | desktop | `network.redirects` |
| `network.api-errors` | The page's API calls succeed: no error status, no GraphQL errors and no JSON that does not parse | standard: [RFC 9110 section 15](https://www.rfc-editor.org/rfc/rfc9110#section-15) | Reliability: faultlessness | failing endpoints ≤ 0 count | major | desktop | `network.api-health` |
| `network.api-latency` | The page's API calls answer within a second | heuristic | Performance efficiency: time behaviour | slowest call ≤ 1000 ms | minor | desktop | `network.api-health` |
| `network.consent-reject-option` | The consent banner offers a way to reject non-necessary cookies on its first level | heuristic | Security: confidentiality | none | minor | desktop | `network.privacy-signals` |
| `network.no-tracking-before-consent` | No third-party cookie is set, and no advertising, analytics or social media service is contacted, before any consent choice | heuristic | Security: confidentiality | tracking signals before the choice ≤ 0 count | minor | desktop | `network.privacy-signals` |
| `network.rejection-honored` | After the visitor rejects cookies, no new third-party cookie is set and no advertising, analytics or social media service is contacted | heuristic | Security: confidentiality | tracking signals after the rejection ≤ 0 count | major | desktop | `network.privacy-signals` |
| `network.search-requests` | The requests the search makes while the visitor types succeed | consistency | Reliability: faultlessness | failed search requests ≤ 0 count | major | desktop | `network.search` |
| `network.search-debounce` | The search waits for a pause in typing before asking the server | heuristic | Performance efficiency: resource utilization | requests per character typed ≤ 0.5 ratio | minor | desktop | `network.search` |
| `network.search-latency` | Search suggestions answer within a second | heuristic | Performance efficiency: time behaviour | slowest search request ≤ 1000 ms | minor | desktop | `network.search` |
| `network.lazy-requests` | What the page loads as the visitor scrolls arrives | consistency | Reliability: faultlessness | failed requests while scrolling ≤ 0 count | major | desktop | `network.lazy-requests` |
| `network.third-party-main-thread` | No third-party script holds the main thread for 50 ms or more at once | heuristic | Performance efficiency: time behaviour | third-party scripts with a long run ≤ 0 count | minor | desktop | `network.third-party-budget` |

## Performance

| Check | Verifies | Oracle | Quality | Threshold | Severity | Devices | Scenario |
|---|---|---|---|---|---|---|---|
| `performance.lcp` | The largest content element renders quickly | standard: [Core Web Vitals LCP](https://web.dev/articles/lcp) | Performance efficiency: time behaviour | LCP ≤ 2500 ms; review ≤ 4000 ms | major | all | `performance.core` |
| `performance.cls` | The page does not shift its content as it loads | standard: [Core Web Vitals CLS](https://web.dev/articles/cls) | Performance efficiency: time behaviour | CLS ≤ 0.1 score; review ≤ 0.25 score | major | all | `performance.core` |
| `performance.tbt` | Long tasks do not keep the main thread from answering while the page loads | standard: [Lighthouse Total Blocking Time](https://developer.chrome.com/docs/lighthouse/performance/lighthouse-total-blocking-time) | Performance efficiency: time behaviour | TBT ≤ 200 ms; review ≤ 600 ms | minor | all | `performance.core` |
| `performance.fcp` | The page shows its first content quickly | standard: [web.dev FCP](https://web.dev/articles/fcp) | Performance efficiency: time behaviour | FCP ≤ 1800 ms; review ≤ 3000 ms | minor | all | `performance.core` |
| `performance.lcp-request` | The image that is the largest content is requested early: not lazy-loaded, and found in the HTML the server sends | heuristic | Performance efficiency: time behaviour | none | minor | all | `performance.core` |
| `performance.savings` | No fix Lighthouse estimates would save 100 ms or more, or 0.05 of layout shift, is left undone | heuristic | Performance efficiency: time behaviour | none | info | all | `performance.core` |
| `performance.inp` | The page answers each of the safe interactions quickly, on a phone's slower CPU | standard: [Core Web Vitals INP](https://web.dev/articles/inp) | Performance efficiency: time behaviour | INP ≤ 200 ms; review ≤ 500 ms | major | mobile | `performance.interaction` |
| `performance.image-size` | No image sends 20 KB or more of pixels the screen cannot show at its pixel density | heuristic | Performance efficiency: resource utilization | none | minor | all | `performance.media-weight` |
| `performance.image-format` | Images of 20 KB or more are sent as WebP or AVIF, not JPEG, PNG or GIF | heuristic | Performance efficiency: resource utilization | none | minor | all | `performance.media-weight` |
| `performance.offscreen-images` | Images of 20 KB or more two screens or more below the top wait until the visitor scrolls near them | heuristic | Performance efficiency: resource utilization | none | minor | all | `performance.media-weight` |
| `performance.scroll-growth` | A feed that grows as it scrolls keeps its DOM and its memory bounded | heuristic | Performance efficiency: resource utilization | none | minor | desktop | `performance.infinite-scroll` |
| `performance.load-capacity` | On a local or verified target, the page keeps its errors under 5% and its p95 latency within five times the single-connection p95 as concurrent connections grow | heuristic | Performance efficiency: capacity | none | major | desktop | `performance.load-test` |

The performance checks judge Lighthouse lab runs, on the mobile preset and on the desktop one, each on its own and never averaged across them ([ADR-0025](adr/0025-adaptive-lab-runs.md)). A preset is judged by the median of one to three runs, and a finding is confirmed when every run shows it. A result's device is `lighthouse:mobile` or `lighthouse:desktop`. Time to first byte is judged once, by `network.ttfb`.

The other performance checks use what the browser reports ([ADR-0026](adr/0026-performance-live-measurements.md)):

- **Images:** the images of capture A, confirmed on capture B, and of the Galaxy S25 capture, with no load of their own. Only an image of 20 KB or more counts, and an oversized one only when the pixels it wastes weigh 20 KB or more. An image both devices show is one finding.
- **Interactions:** `performance.inp` judges the slowest of the safe interactions in one session on the Galaxy S25, with its CPU slowed 4 times. It is confirmed when the same control is slow again, and it is never the page's field INP. Event Timing records no interaction under 16 ms, so a session whose clicks leave no entry passes: every interaction answered faster.
- **Scrolling:** `performance.scroll-growth` scrolls a desktop session to the end five times and measures the DOM and the JavaScript heap after a garbage collection at each step.

`performance.load-capacity` is the load test, off by default. It runs only when the run asks for it, on a local target with local targets allowed or an origin verified by the ownership file, and after the user confirms its summary ([ADR-0004](adr/0004-load-testing-only-on-verified-targets.md), [ADR-0027](adr/0027-load-generator-and-gate.md)). It sends GET requests to the page alone, in a ramp of 1, 5, 10, 25 and 50 concurrent connections of 10 s each; the first step is the baseline. A step whose errors exceed 5%, or whose p95 exceeds five times the baseline's (at least 20 ms), stops the ramp: that step is the knee, and the check goes to review. A result's device is `load`, the machine that sent the load. Its reason states how the target was verified, the parameters, why the ramp ended and its caveats: one client machine, warm caches, one URL.
