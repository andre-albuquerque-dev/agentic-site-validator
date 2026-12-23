# Scenario catalog

Scenarios are how the agents adapt to each site. The lead profiles the page, selects the scenarios whose rules match, ranks them by risk and briefs each agent. Core scenarios run on every site. The decisions behind this design are [ADR-0009](adr/0009-adaptive-scenario-planning.md) and, for search, [ADR-0011](adr/0011-typing-in-search-fields.md).

## Site profile

Reconnaissance records each signal with the evidence that produced it.

| Signal | Detected from |
|---|---|
| Product or product listing | schema.org `Product`, `Offer` or `ItemList`; Open Graph type `product`; price patterns; add-to-cart controls |
| Article | schema.org `Article`, `NewsArticle` or `BlogPosting`; Open Graph type `article`; an `article` element with long text |
| Documentation | Sidebar navigation with many same-site links, `pre` and `code` blocks, documentation generators in the `generator` meta tag |
| Landing page | Few internal links, a hero section, prominent calls to action |
| Web app | Client-side rendering, an application shell, little server-rendered content |
| Form-centric page | Forms as the main content |
| Search | A field classified as search under [ADR-0011](adr/0011-typing-in-search-fields.md), and whether it shows suggestions as the user types |
| Language | The `lang` attribute; the language of the visible text, read from its common words in English, Portuguese, Spanish, French, German or Italian; `hreflang` links; a language switcher. The declared and the read language are kept apart, since a mismatch fails WCAG 2.2 SC 3.1.1 |
| Framework | Framework globals and attributes, for example `__NEXT_DATA__`, `__NUXT__` and `ng-version`, and the `generator` meta tag |
| Rendering mode | Text present in the server's HTML compared with the text after scripts run |
| Features | Forms, menus, tabs, accordions, dialogs, carousels, lazy-loaded media, infinite scroll, video, iframes, a consent banner, the share of third-party requests |

## Safety classes

| Class | What the scenario may do |
|---|---|
| `passive` | Observe only: the page load, the DOM, network, console and screenshots. |
| `interactive` | Use the safe action vocabulary: scroll, hover, press Escape, resize, wait, and click classified UI controls. The network and navigation guards are active. |
| `search` | Everything in `interactive`, plus typing a page-derived term and a no-results term into a field classified as search, then clearing it. Never submits ([ADR-0011](adr/0011-typing-in-search-fields.md)). |
| `load` | Generate load, only on local or verified targets ([ADR-0004](adr/0004-load-testing-only-on-verified-targets.md)). |

## Scenarios by agent

### `visual`

| Scenario | Runs when | What it does | Class |
|---|---|---|---|
| `visual.core` | Always | Broken images, visible error text, encoding errors, untranslated keys, overlapping and clipped elements | `passive` |
| `visual.design` | Always | Judges how the page looks on one computer and one phone: simplicity, variety, color and craft, each from what was measured on the page ([ADR-0043](adr/0043-design-grade-and-review.md)) | `passive` |
| `visual.lazy-media` | Lazy-loaded media or a long page | Scrolls in steps, waits for media, re-checks images and video posters | `interactive` |
| `visual.carousel` | A carousel | Advances every slide with its own controls and checks each slide's images and text | `interactive` |
| `visual.tabs-accordions` | Tabs or accordions | Opens each panel and checks that it renders without error text or empty content | `interactive` |
| `visual.dialogs` | Buttons that open dialogs | Opens up to three dialogs and checks that each fits the viewport, shows content and closes | `interactive` |
| `visual.price-rendering` | A product or product listing | Checks prices for rendering bugs: `NaN`, `undefined`, a missing currency, unformatted numbers, an old price lower than the new one | `passive` |
| `visual.search` | Search | Types both terms on the desktop profile and the term that matches nothing on one phone, and checks that suggestions and the empty state render without defects or sideways scroll | `search` |

### `responsive`

| Scenario | Runs when | What it does | Class |
|---|---|---|---|
| `responsive.core` | Always | The eight [device profiles](DEVICES.md): overflow, viewport meta tag, touch targets, legibility | `passive` |
| `responsive.mobile-navigation` | Desktop navigation with links | On one phone of each engine, opens the menu toggle and checks that the desktop navigation's destinations are reachable | `interactive` |
| `responsive.sticky-coverage` | Fixed or sticky elements | Measures how much of each phone's viewport they cover while scrolling | `interactive` |
| `responsive.orientation` | A web app or a media-heavy page | Turns the loaded page to landscape on one phone of each engine and the tablet, and checks that it does not scroll sideways | `interactive` |

### `dom`

| Scenario | Runs when | What it does | Class |
|---|---|---|---|
| `dom.core` | Always | Structure, semantics, accessibility tree, testability inventory and selector suggestions | `passive` |
| `dom.seo` | Always | Title, meta description, canonical link, heading outline, `lang`, `hreflang`, robots meta tag and structured data validity | `passive` |
| `dom.forms` | Forms | Labels, input types, `autocomplete`, required-field markup and a test ID for every field and button, without typing or submitting | `passive` |
| `dom.dynamic-content` | Menus, tabs, accordions or dialogs | Inventories the elements that show only after the safe interactions of capture I, read while each state is open, and includes them in the suggestions | `interactive` |
| `dom.repeated-items` | Lists of similar items, such as product cards | Suggests one stable test ID pattern per item instead of position-based selectors | `passive` |
| `dom.in-page-links` | Links to fragments (`#section`) | Checks that every fragment points to an existing element | `passive` |
| `dom.search` | Search | Reads the search field while capture I's term is in it, and audits its suggestions against the combobox pattern; their locators join `dom.dynamic-content` | `search` |

### `console`

| Scenario | Runs when | What it does | Class |
|---|---|---|---|
| `console.core` | Always | Collects errors and warnings during load and confirms them on a second load | `passive` |
| `console.interaction-smoke` | Interactive controls or search | Captures errors that appear only after the safe interactions and the search typing in the shared context | `interactive` |
| `console.proposed-journeys` | The lead composed journeys with Claude ([ADR-0031](adr/0031-agent-loop-tools-and-journeys.md)) | Runs each journey (safe steps on controls named by role) on a fresh load and captures the errors it raises, step by step | `interactive` |
| `console.hydration` | A framework that renders on the server and the client | Flags hydration mismatch errors and warnings | `passive` |
| `console.third-party` | A high share of third-party requests | Separates third-party noise from first-party errors | `passive` |

### `network`

| Scenario | Runs when | What it does | Class |
|---|---|---|---|
| `network.core` | Always | Failed requests, 4xx and 5xx responses, slow and heavy responses, compression, caching, mixed content | `passive` |
| `network.security-headers` | An HTML main document | Compares the main document's response headers with the OWASP Secure Headers Project, and flags headers that reveal software versions | `passive` |
| `network.privacy-signals` | Always | Lists the cookies (names, domains and flags, never values) and the tracking services contacted before any consent choice, checks whether a consent banner offers a reject option, and, after the tool rejects through it, what is still set or contacted. Signals for review, not a legal assessment | `passive` |
| `network.api-health` | `fetch`, XHR or GraphQL calls | Groups calls by endpoint, with identifiers in the path folded together, and flags error statuses, GraphQL `errors`, JSON that does not parse and calls slower than a second | `passive` |
| `network.search` | Search | Analyzes the requests made while the tool types one safe term in the search field (ADR-0011): failures, latency and requests per character typed. Requests the safety policy blocked are counted, never reported | `passive` |
| `network.lazy-requests` | Lazy content or infinite scroll | Judges the requests triggered by the readiness ladder's bounded scroll: what fails to arrive | `interactive` |
| `network.third-party-budget` | A high share of third-party requests | Names each third-party service, with the Third Party Web dataset, and measures its requests, bytes and main-thread time; flags a script that holds the main thread for 50 ms or more at once | `passive` |
| `network.redirects` | A redirected main document | Checks the chain length and the upgrade to HTTPS | `passive` |

### `performance`

| Scenario | Runs when | What it does | Class |
|---|---|---|---|
| `performance.core` | Always | Lighthouse on mobile and desktop presets (median of one to three runs) and in-page Core Web Vitals | `passive` |
| `performance.interaction` | Interactive controls | Measures the responsiveness of the safe interactions on a phone with its CPU slowed 4 times | `interactive` |
| `performance.media-weight` | A media-heavy page | Image formats, intrinsic size compared with rendered size, lazy loading below the fold | `passive` |
| `performance.infinite-scroll` | Infinite scroll | Scrolls a bounded number of times and tracks DOM size and JavaScript heap growth | `interactive` |
| `performance.load-test` | A local or verified target, with the user's confirmation | Ramped load with hard ceilings and safety stops | `load` |

## Priorities by page type

| Page type | Scenarios ranked first |
|---|---|
| Product or product listing | `visual.price-rendering`, `visual.carousel`, `dom.repeated-items`, `visual.search`, `performance.media-weight` |
| Article | `visual.lazy-media`, `performance.media-weight`, `network.third-party-budget`, `responsive.sticky-coverage` |
| Web app | `console.interaction-smoke`, `network.api-health`, `console.hydration`, `dom.dynamic-content` |
| Documentation | `dom.search`, `responsive.mobile-navigation`, `dom.in-page-links`, `responsive.core` |
| Landing page | `visual.design`, `performance.core`, `visual.core`, `responsive.core`, `dom.seo` |
| Form-centric page | `dom.forms`, `responsive.core`, `network.privacy-signals` |

### What each page has to get right

Each type also has a test basis ([ADR-0046](adr/0046-test-basis-by-page-type.md)): what a visitor comes to do there, what fails them the most, and the ISTQB techniques of every scenario. It reaches the agents in their briefs and the reader in the report. It never changes a result.

| Page type | A visitor comes to |
|---|---|
| Product or product listing | Compare products and buy with confidence |
| Article | Read a text without effort |
| Web app | Finish a task and trust the result |
| Documentation | Find one answer quickly |
| Landing page | Understand the offer in seconds and take the next step |
| Form-centric page | Fill the form once and get it right |

## How the plan ranks scenarios

The planner ([`scenarios/planner.ts`](../packages/engine/src/scenarios/planner.ts)) gives each applicable scenario a risk: impact times likelihood.

- **Impact:** 3 for the page type's priorities above, a little less for each later one; 2 for core scenarios; 1 for the rest.
- **Likelihood:** 1 when the profile shows the signal; 0.5 when reconnaissance cannot see it, such as a sticky header, which only computed styles reveal. The agent then confirms the scenario applies, or skips it with the reason.
- A media-heavy page has a video or at least 15 images, the tool's threshold.

Each agent runs at most 10 scenarios, highest risk first. The plan records why each one was chosen or skipped, not applicable or out of budget, and every brief carries its reasons.

## Follow-ups

Agents add follow-ups on their own to scope a finding, within their budget (three per finding by default).

| Trigger | Follow-up | Agent |
|---|---|---|
| Horizontal overflow on some devices only | Scans the widths between a passing and a failing device to find where the layout breaks | `responsive` |
| A broken image | Re-checks it after scrolling and at another pixel ratio, and looks up its request on the evidence board | `visual` |
| A console error after an interaction | Replays the interaction in a fresh context to confirm it | `console` |
| An API error | Checks whether the same endpoint fails again on a second page load | `network` |
| No suggestions after typing | Types the second term, then checks whether a suggestions request was sent, failed or was blocked by the safety policy | `dom`, `network` |
| A poor Largest Contentful Paint | Identifies the LCP element and the chain of resources it waits for | `performance` |

## Adding a scenario

1. Define it in the catalog module ([`scenarios/catalog.ts`](../packages/engine/src/scenarios/catalog.ts)) with its applicability rule and safety class. A test keeps the module and this page in step.
2. Name its test technique in [`scenarios/test-basis.ts`](../packages/engine/src/scenarios/test-basis.ts). A test fails without it.
3. Add a fixture page where it must run and one where it must not.
4. Document it in this page in the same pull request.
