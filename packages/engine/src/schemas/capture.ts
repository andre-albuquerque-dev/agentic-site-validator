/**
 * A capture (ADR-0018): one load of the page under one device profile,
 * recorded once and read by every agent that needs that state. It keeps
 * metadata and a redacted snapshot, never response bodies or form values, and
 * every list has a cap. A capture can be stored as JSON and read back, so
 * analyzers run in golden tests without a browser; images of the page, taken
 * only for the designer's review, stay in memory. Cookies are kept by name and
 * flags, never values, and an API response only by what its body showed.
 */
import { z } from 'zod';

/** Caps per capture, so the memory captures hold stays bounded (ADR-0020 counts it). */
export const CAPTURE_LIMITS = {
  requests: 500,
  console: 200,
  pageErrors: 100,
  html: 2_000_000,
  aria: 500_000,
  images: 300,
  interactive: 300,
  text: 500,
  screenshotBytes: 6 * 1024 ** 2,
  interactions: 40,
  /** Chromium stops following redirects after 20. */
  redirects: 20,
  cookies: 200,
  /** The consent banner's controls, by name. */
  consentControls: 20,
  /** Scripts with main-thread time. */
  scripts: 100,
  /** The start of a failed API response's body, redacted (network-triage). */
  apiSnippet: 300,
  /** API response bodies larger than this are not read. */
  apiBodyBytes: 512 * 1024,
  /** Elements that make the page wider than the viewport. */
  overflow: 10,
  /** Where most of the small text is. */
  textSamples: 5,
  /** Fixed and sticky elements covering the viewport. */
  stickyElements: 10,
  /** Backgrounds, posters and icons that did not load. */
  media: 100,
  /** Texts that look like rendering bugs or error messages. */
  visibleTexts: 50,
  /** Containers that cut their text. */
  clipped: 20,
  /** Controls another element covers. */
  covered: 20,
  prices: 60,
  /** Links in the page's navigation. */
  navigation: 100,
  /** Lists of repeated items, such as product cards (testability-selectors). */
  groups: 20,
  /** Ids that more than one element has. */
  duplicateIds: 20,
  headings: 100,
  /** JSON-LD blocks. */
  structuredData: 20,
  /** Links within the page whose target is missing, and hreflang alternates. */
  fragmentLinks: 50,
  /** axe rules that failed. */
  axeRules: 50,
  /** Shown form fields: text inputs, selects and text areas. */
  formFields: 50,
  /** States a control opened during the interactions, and the elements that showed in them. */
  openedStates: 10,
  openedElements: 60,
} as const;

/**
 * The response headers a capture keeps for every request: how it was
 * delivered, for the network agent's compression and cache checks. Never
 * cookies or credentials.
 */
export const DELIVERY_HEADERS = [
  'content-type',
  'content-encoding',
  'content-length',
  'cache-control',
  'expires',
  'etag',
  'last-modified',
  'vary',
  'age',
] as const;

const Text = z.string().max(CAPTURE_LIMITS.text);

export const CapturedRequest = z.strictObject({
  method: z.string(),
  url: z.string(),
  resourceType: z.string(),
  status: z.int().optional(),
  /** Why the request failed before a response, as the browser says it. */
  failure: Text.optional(),
  /** From the start of the request to the end of its response. */
  durationMs: z.number().nonnegative().optional(),
  /** The response body's size on the wire, when the browser reports it. */
  bodyBytes: z.int().nonnegative().optional(),
  /** The response's DELIVERY_HEADERS, as sent. */
  headers: z.record(z.string(), Text).optional(),
  /** Why the egress proxy refused the request's host, when it did (ADR-0016). */
  refusal: Text.optional(),
  /** For a `fetch` or XHR call: what its response body showed, never the body itself. */
  api: z
    .strictObject({
      /** A GraphQL call, with its operation's name when the request gives one. */
      graphql: z.strictObject({ operation: Text.optional() }).optional(),
      /** The body was declared JSON and does not parse (RFC 8259). */
      invalidJson: z.literal(true).optional(),
      /** Entries in a GraphQL response's `errors` list (GraphQL specification, section 7.1.2). */
      graphqlErrors: z.int().positive().optional(),
      /** The start of the body when the call failed, for the report: redacted before any agent reads it. */
      snippet: z.string().max(CAPTURE_LIMITS.apiSnippet).optional(),
    })
    .optional(),
});
export type CapturedRequest = z.infer<typeof CapturedRequest>;

/** A cookie by name and flags: its value is never read into a capture (ADR-0013). */
export const CapturedCookie = z.strictObject({
  name: Text,
  domain: z.string(),
  secure: z.boolean(),
  httpOnly: z.boolean(),
  sameSite: z.enum(['Strict', 'Lax', 'None']).optional(),
  /** Days until it expires; absent for a session cookie. */
  expiresInDays: z.number().optional(),
});
export type CapturedCookie = z.infer<typeof CapturedCookie>;

const Cookies = z.array(CapturedCookie).max(CAPTURE_LIMITS.cookies);

const Box = { x: z.number(), y: z.number(), width: z.number(), height: z.number() };

/**
 * Why an element makes the page wider than the viewport (css-rendering-failures):
 * text too long to wrap, text that may not wrap, media at its own width, a flex
 * or grid item that will not shrink, an element sized in `vw`, a min-width or
 * a width wider than its container, or an offset that pushes it out.
 */
export const OVERFLOW_CAUSES = [
  'text',
  'no-wrap',
  'media',
  'flex-item',
  'grid-item',
  'viewport-units',
  'min-width',
  'width',
  'position',
] as const;
export type OverflowKind = (typeof OVERFLOW_CAUSES)[number];

/** The layout facts the responsive and visual agents read (responsive-audit). */
const LayoutFacts = {
  /** The last viewport meta tag's `content`; absent without one. */
  viewportMeta: Text.optional(),
  /** What makes the page wider than the viewport, by cause (css-rendering-failures); empty when it fits. */
  overflow: z
    .array(
      z.strictObject({
        selector: Text,
        tag: z.string(),
        /** Where its content ends, in CSS pixels from the page's left edge. */
        right: z.number(),
        width: z.number(),
        cause: z.enum(OVERFLOW_CAUSES),
      }),
    )
    .max(CAPTURE_LIMITS.overflow)
    .optional(),
  /** Visible text by the size it shows at: how much is below 12 px, and where. */
  textSizes: z
    .strictObject({
      chars: z.int().nonnegative(),
      smallChars: z.int().nonnegative(),
      smallestPx: z.number().optional(),
      /** The page's zoom when it is not 1: sizes are the computed ones times this. */
      scale: z.number().positive().optional(),
      samples: z
        .array(z.strictObject({ selector: Text, fontSizePx: z.number(), chars: z.int().nonnegative() }))
        .max(CAPTURE_LIMITS.textSamples),
    })
    .optional(),
  /** On touch devices: what fixed and stuck sticky elements cover while the page scrolls. */
  sticky: z
    .strictObject({
      maxCoveragePct: z.number().min(0).max(100),
      scrollY: z.number(),
      elements: z
        .array(z.strictObject({ selector: Text, position: z.string(), ...Box }))
        .max(CAPTURE_LIMITS.stickyElements),
    })
    .optional(),
};

/**
 * A destination the page's navigation offers (responsive-audit, Navigation
 * parity): a link in `nav`, a `navigation` landmark or the header, by where it
 * leads, and whether it shows now.
 */
const NavigationLink = z.strictObject({
  name: Text,
  /** Where it leads: the path and query, or the fragment of a link within the page. */
  to: Text,
  shown: z.boolean(),
});

/** An interactive element as a target (WCAG 2.2 SC 2.5.8): its box, and what exempts it. */
const Target = z.strictObject({
  tag: z.string(),
  role: z.string().optional(),
  name: Text,
  selector: Text.optional(),
  ...Box,
  hidden: z.literal(true).optional(),
  /** A link inside a sentence. */
  inline: z.literal(true).optional(),
  /** A form control the browser draws, as the author left it. */
  native: z.literal(true).optional(),
});

/** Where a text shows (visual-defect-detection): what tells an error message from content that mentions an error. */
export const TEXT_CONTEXTS = ['alert', 'title', 'heading', 'main', 'other'] as const;

/** What the page shows, for the visual agent (visual-defect-detection): taken for capture A and device captures. */
const VisualFacts = z.strictObject({
  /** Shown backgrounds, video posters and SVG icons whose image did not load. */
  media: z
    .array(
      z.strictObject({
        kind: z.enum(['background', 'poster', 'icon', 'sprite']),
        url: z.string().max(2_000),
        failed: Text,
        selector: Text,
        ...Box,
      }),
    )
    .max(CAPTURE_LIMITS.media),
  /** Backgrounds, posters and icons the page shows, loaded or not. */
  mediaTotal: z.int().nonnegative(),
  /** Visible texts that look like rendering bugs or error messages, outside code and form fields. */
  texts: z
    .array(
      z.strictObject({
        text: Text,
        selector: Text,
        context: z.enum(TEXT_CONTEXTS),
        /** Characters in the block around it: a long paragraph is content, not a message. */
        blockChars: z.int().nonnegative(),
      }),
    )
    .max(CAPTURE_LIMITS.visibleTexts),
  /** The main content's text when it is short: an error message may have replaced it. */
  mainText: Text.optional(),
  /** Containers that cut their text without an ellipsis or a line clamp. */
  clipped: z
    .array(
      z.strictObject({
        selector: Text,
        text: Text,
        axis: z.enum(['x', 'y']),
        cutPx: z.number().nonnegative(),
      }),
    )
    .max(CAPTURE_LIMITS.clipped),
  /** Controls whose center an unrelated element covers. */
  covered: z
    .array(z.strictObject({ selector: Text, name: Text, by: Text, ...Box }))
    .max(CAPTURE_LIMITS.covered),
  /** Controls tested for that: the ones whose center came into view. */
  coveredTested: z.int().nonnegative(),
  /** Elements the markup names as prices that show a value. */
  prices: z
    .array(
      z.strictObject({
        text: Text,
        selector: Text,
        /** Struck through, or named as the price before a discount. */
        old: z.literal(true).optional(),
        /** Shows a floating-point tail, read before redaction could take its digits for a card number. */
        tail: z.literal(true).optional(),
        /** Prices that share a container share a group. */
        group: z.int().nonnegative().optional(),
      }),
    )
    .max(CAPTURE_LIMITS.prices),
  /** The document's `lang`, which says how its prices should be written. */
  lang: Text.optional(),
});

/**
 * An interactive element and the best locator that finds exactly it, tried
 * with Playwright's own engine. `weakness` says why there is no resilient
 * one: no accessible name, a name others share, or a name holding content
 * that changes, such as a price.
 */
const TestedElement = z.strictObject({
  tag: z.string(),
  selector: Text,
  role: z.string().optional(),
  name: Text,
  landmark: z.string().optional(),
  /** The list it belongs to, as an index into `groups`. */
  group: z.int().nonnegative().optional(),
  itemText: Text.optional(),
  testId: Text.optional(),
  id: Text.optional(),
  generatedId: z.literal(true).optional(),
  /** Playwright code that finds exactly this element. */
  locator: Text.optional(),
  via: z.enum(['role', 'landmark', 'item', 'label', 'placeholder', 'testId', 'title', 'id']).optional(),
  weakness: z.enum(['no-name', 'not-unique', 'volatile']).optional(),
});

const Testability = z.strictObject({
  elements: z.array(TestedElement).max(CAPTURE_LIMITS.interactive),
  /** Shown interactive elements, before the cap. */
  total: z.int().nonnegative(),
  /** Elements whose locators were tried: fewer than `elements` allows when the time ran out. */
  checked: z.int().nonnegative(),
  /** Interactive elements not shown, such as a closed menu's links. */
  hidden: z.int().nonnegative(),
  groups: z
    .array(z.strictObject({ selector: Text, count: z.int().positive(), testId: Text.optional() }))
    .max(CAPTURE_LIMITS.groups),
  duplicateIds: z
    .array(z.strictObject({ id: Text, count: z.int().positive(), referenced: z.boolean() }))
    .max(CAPTURE_LIMITS.duplicateIds),
  duplicateIdsTotal: z.int().nonnegative(),
});

const DocumentFacts = z.strictObject({
  lang: Text.optional(),
  title: Text.optional(),
  description: Text.optional(),
  canonical: z.array(Text).max(CAPTURE_LIMITS.fragmentLinks),
  robots: Text.optional(),
  hreflang: z.array(z.strictObject({ lang: Text, href: Text })).max(CAPTURE_LIMITS.fragmentLinks),
  headings: z
    .array(z.strictObject({ level: z.int().min(1).max(9), text: Text }))
    .max(CAPTURE_LIMITS.headings),
  headingsTotal: z.int().nonnegative(),
  /** Each JSON-LD block: whether it parses and the types it declares, never its content. */
  structuredData: z
    .array(z.strictObject({ valid: z.boolean(), types: z.array(Text).max(10), error: Text.optional() }))
    .max(CAPTURE_LIMITS.structuredData),
  missingTargets: z.array(z.strictObject({ to: Text, name: Text })).max(CAPTURE_LIMITS.fragmentLinks),
  fragmentLinks: z.int().nonnegative(),
  /** The Open Graph image a share preview shows, as written; absent in captures before stage 7b. */
  ogImage: Text.optional(),
  /** Characters of text in the server's HTML, before any script ran, and on the page as it shows (search-visibility). */
  serverTextChars: z.int().nonnegative().optional(),
  renderedTextChars: z.int().nonnegative().optional(),
});

/**
 * A shown form field, by its markup only: never its value (forms-audit).
 * `nameFrom` says where its accessible name comes from; `hint` joins its
 * `name` and `id` attributes and its label, to tell what it asks for.
 */
const FormField = z.strictObject({
  selector: Text,
  /** The input's `type`, or the tag of a select or text area. */
  type: z.string().max(30),
  name: Text,
  nameFrom: z.enum(['aria', 'label', 'title', 'placeholder', 'none']),
  autocomplete: z.string().max(100).optional(),
  /** `required` or `aria-required="true"`. */
  required: z.boolean(),
  /** Its label marks it required, with an asterisk or the word. */
  markedRequired: z.boolean(),
  hint: Text,
});

const FormFacts = z.strictObject({
  fields: z.array(FormField).max(CAPTURE_LIMITS.formFields),
  /** Shown fields, before the cap. */
  total: z.int().nonnegative(),
});

/**
 * What the interactions of captures I and R opened (capture/opened.ts): for
 * each state a control or the typed term showed, the interactive elements
 * that were not shown before, with their locators; and the search field as
 * the typed term left it.
 */
const OpenedFacts = z.strictObject({
  states: z
    .array(
      z.strictObject({ label: Text, elements: z.array(TestedElement).max(CAPTURE_LIMITS.openedElements) }),
    )
    .max(CAPTURE_LIMITS.openedStates),
  search: z
    .strictObject({
      selector: Text,
      role: z.string().max(30).optional(),
      name: Text,
      /** `aria-expanded` as written. */
      expanded: z.string().max(10).optional(),
      /** The element `aria-controls` or `aria-owns` names exists and shows. */
      controlsShown: z.boolean(),
      /** Options inside it, by `role="option"`. */
      options: z.int().nonnegative(),
      /** Interactive elements that showed while the term was typed: the suggestions. */
      appeared: z.int().nonnegative(),
    })
    .optional(),
});

/**
 * axe-core's WCAG A and AA failures, one entry per rule, with the elements it
 * names; `incomplete` counts the rules axe could not decide, for manual review.
 */
const AxeFacts = z.strictObject({
  violations: z
    .array(
      z.strictObject({
        rule: z.string().max(100),
        impact: z.enum(['critical', 'serious', 'moderate', 'minor']),
        help: Text,
        helpUrl: z.string().max(300),
        /** The success criteria, as axe tags them: `wcag143` is 1.4.3. */
        criteria: z.array(z.string().max(10)).max(10),
        count: z.int().positive(),
        targets: z.array(z.strictObject({ selector: Text, snippet: Text })).max(5),
        summary: Text.optional(),
      }),
    )
    .max(CAPTURE_LIMITS.axeRules),
  incomplete: z.int().nonnegative(),
});

const Measured = z.number().nonnegative();
const Part = z.number().min(0).max(1);

/** The design facts that single elements show, so the report can name one. */
export const EXEMPLIFIED = [
  'crowdedText',
  'centeredText',
  'longLines',
  'defaultLinks',
  'faintText',
  'smallText',
  'controlHeight',
  'plainControls',
  'blurredImages',
  'stretchedImages',
] as const;

/** An element that shows a fact, by what it says on the page (capture/in-page-design.ts, `saying`). */
export const DesignExample = z.strictObject({ fact: z.enum(EXEMPLIFIED), text: z.string().min(1) });
export type DesignExample = z.infer<typeof DesignExample>;

/**
 * What the page's design is judged by (ADR-0043, capture/design.ts); null
 * where the page has nothing to measure. Shares go from 0 to 1, sizes are in
 * CSS pixels as they show on the screen, and a first look is two screens.
 */
export const DesignFacts = z.strictObject({
  /** Characters of the page's text, its footer left out. */
  textChars: Measured,
  /** Texts a first look meets, each in an element of its own. */
  textBlocks: Measured,
  /** Those closer to another than a space between two words. */
  crowdedText: Part.nullable(),
  /** The first look's part that ad networks fill or hold. */
  adSpace: Part,
  /** The first screen's pixels on a contour (capture/pixels.ts). */
  contours: Part.nullable(),
  /** Text centered or justified. */
  centeredText: Part.nullable(),
  /** Text of paragraphs whose lines run over 85 characters. */
  longLines: Part.nullable(),
  /** The largest text of the first screen over the body's. */
  typeScale: Measured.nullable(),
  /** The largest picture's part of the first screen. */
  imagery: Part,
  /** Buttons of the first look that stand out from what is behind them. */
  mainActions: Measured.nullable(),
  /** Hues, out of twelve, that the first look's text and surfaces use. */
  hues: Measured,
  /** Texts of links in the browser's own blue or purple. */
  defaultLinks: Part.nullable(),
  /** Text of the first screen under WCAG's minimum contrast with a plain background. */
  faintText: Part.nullable(),
  /** Text under 14 px. */
  smallText: Part.nullable(),
  /** Line height of paragraphs over their font size. */
  lineHeight: Measured.nullable(),
  /** Text in the font a browser uses when the page chooses none. */
  defaultFont: Part.nullable(),
  fontFamilies: Measured,
  controlHeight: Measured.nullable(),
  /** Fields and buttons as the browser draws them by default. */
  plainControls: Part.nullable(),
  /** Images shown larger than their own pixels, and out of their proportion. */
  blurredImages: Part.nullable(),
  stretchedImages: Part.nullable(),
  /** Elements and attributes HTML declares obsolete. */
  obsoleteMarkup: Measured,
  /** The part of the first screen a table lays out. */
  tableLayout: Part,
  /** At most two examples of each fact, the clearest first, whether or not the page falls short of it. */
  examples: z.array(DesignExample).max(EXEMPLIFIED.length * 2),
});
export type DesignFacts = z.infer<typeof DesignFacts>;

export const Capture = z.strictObject({
  /** `A` (reconnaissance), `B` (reproduction), `I` (interactions), `R` (interactions replayed) or `device:<id>`. */
  id: z.string().regex(/^(A|B|I|R|device:[a-z0-9-]+)$/),
  device: z.string(),
  url: z.string(),
  finalUrl: z.string(),
  status: z.int().optional(),
  /** The main document's `Retry-After`, as sent. */
  retryAfter: z.string().optional(),
  /** The main document's response headers, without cookies. */
  headers: z.record(z.string(), z.string()),
  /** The redirects before the main document, oldest first. */
  redirects: z
    .array(
      z.strictObject({
        url: z.string(),
        status: z.int().optional(),
        /** Made by the browser itself, such as an upgrade to HTTPS for an HSTS host: no round trip. */
        internal: z.literal(true).optional(),
      }),
    )
    .max(CAPTURE_LIMITS.redirects),
  /**
   * Whether the browser treats the page as a secure context (W3C Secure
   * Contexts): HTTPS, or a loopback origin such as `http://127.0.0.1`.
   */
  secureContext: z.boolean().optional(),
  takenAt: z.iso.datetime(),
  durationMs: z.number().nonnegative(),
  /** An obstacle the capture met (ADR-0018, section 4): its checks become inconclusive. */
  blocked: z.strictObject({ kind: z.string(), reason: z.string() }).optional(),
  requests: z.array(CapturedRequest).max(CAPTURE_LIMITS.requests),
  console: z
    .array(
      z.strictObject({
        level: z.enum(['error', 'warning', 'info']),
        text: Text,
        source: z.string().optional(),
      }),
    )
    .max(CAPTURE_LIMITS.console),
  pageErrors: z
    .array(
      z.strictObject({
        message: Text,
        /** The script the exception was thrown from: the first URL in its stack. */
        source: z.string().optional(),
      }),
    )
    .max(CAPTURE_LIMITS.pageErrors),
  dom: z.strictObject({
    /** The DOM after readiness, without form values or inline script bodies. */
    html: z.string().max(CAPTURE_LIMITS.html),
    /** The accessibility tree, as Playwright's ARIA snapshot. */
    aria: z.string().max(CAPTURE_LIMITS.aria),
  }),
  layout: z.strictObject({
    viewportWidth: z.number(),
    documentWidth: z.number(),
    documentHeight: z.number(),
    images: z
      .array(
        z.strictObject({
          src: z.string(),
          complete: z.boolean(),
          naturalWidth: z.number(),
          naturalHeight: z.number(),
          ...Box,
          selector: Text.optional(),
          /** Not rendered, or invisible. */
          hidden: z.literal(true).optional(),
          /** Outside what the page shows, such as a carousel's hidden slide. */
          offscreen: z.literal(true).optional(),
          /** Decoration by its author's choice: an empty `alt`, a presentation role, or inside `aria-hidden`. */
          decorative: z.literal(true).optional(),
          lazy: z.enum(['native', 'script']).optional(),
          /** Loaded by script and still showing its placeholder. */
          pending: z.literal(true).optional(),
        }),
      )
      .max(CAPTURE_LIMITS.images),
    interactive: z.array(Target).max(CAPTURE_LIMITS.interactive),
    /** The navigation's destinations; absent in captures taken before stage 6c. */
    navigation: z.array(NavigationLink).max(CAPTURE_LIMITS.navigation).optional(),
    ...LayoutFacts,
  }),
  visual: VisualFacts.optional(),
  /** What its design is judged by; captures A and one phone's, from ADR-0043. */
  design: DesignFacts.optional(),
  /** What a test could find each interactive element by (testability-selectors); captures A and B, from stage 7. */
  testability: Testability.optional(),
  /** The document's metadata and outline (seo, semantic-html-aria); captures A and B, from stage 7. */
  document: DocumentFacts.optional(),
  /** axe-core's WCAG A and AA failures; captures A and B, from stage 7b. */
  axe: AxeFacts.optional(),
  /** The page's form fields; captures A and B, from stage 7c. */
  forms: FormFacts.optional(),
  /** What the safe interactions opened; captures I and R, from stage 7c. */
  opened: OpenedFacts.optional(),
  timing: z.strictObject({
    /** From the start of the navigation, redirects included, to the first byte of the page (web.dev, TTFB). */
    timeToFirstByteMs: z.number().optional(),
    domContentLoadedMs: z.number().optional(),
    loadMs: z.number().optional(),
    firstContentfulPaintMs: z.number().optional(),
    largestContentfulPaintMs: z.number().optional(),
    cumulativeLayoutShift: z.number().optional(),
  }),
  /**
   * Where the request log stood when each of the tool's own phases began: the
   * scroll through the page, the consent choice and the typing in the search
   * field. Requests from that index on came after it.
   */
  marks: z
    .strictObject({
      scroll: z.int().nonnegative().optional(),
      choice: z.int().nonnegative().optional(),
      search: z.int().nonnegative().optional(),
    })
    .optional(),
  /** The privacy signals of the load (privacy-signals): cookies before and after the consent choice, and the banner. */
  privacy: z
    .strictObject({
      /** Cookies in the browser before any consent choice. */
      cookiesBefore: Cookies,
      consent: z.strictObject({
        action: z.enum(['none', 'rejected', 'hidden']),
        banner: z.string().optional(),
        /** The control chosen, or why the banner was hidden instead. */
        control: Text.optional(),
        reason: Text.optional(),
        /** The banner's controls by name: what it offers on its first level. */
        offered: z.array(Text).max(CAPTURE_LIMITS.consentControls),
      }),
      /** Cookies when the capture ended, read only when the banner was rejected. */
      cookiesAfter: Cookies.optional(),
    })
    .optional(),
  /**
   * Main-thread time by script during long animation frames (W3C Long
   * Animation Frames API), where the browser reports it: Chromium only.
   */
  scripts: z
    .array(
      z.strictObject({
        url: z.string(),
        /** Milliseconds the script ran, over all long frames. */
        totalMs: z.number().nonnegative(),
        /** The longest single run, which held the main thread for that long. */
        longestMs: z.number().nonnegative(),
      }),
    )
    .max(CAPTURE_LIMITS.scripts)
    .optional(),
  /** The caps this capture reached, such as `requests` or `screenshot`. */
  capsReached: z.array(z.string()),
  /**
   * In an interaction capture (`I`, replayed as `R`): the safe actions taken
   * after the page settled, and where the console, the page errors and the
   * requests stood when they began, so analyzers tell the load's entries
   * from the ones the actions caused.
   */
  interactions: z
    .strictObject({
      actions: z
        .array(
          z.strictObject({
            action: z.enum(['scroll', 'hover', 'escape', 'resize', 'wait', 'click', 'type']),
            outcome: z.enum(['done', 'refused', 'failed']),
            detail: Text.optional(),
            reason: Text.optional(),
          }),
        )
        .max(CAPTURE_LIMITS.interactions),
      consoleFrom: z.int().nonnegative(),
      pageErrorsFrom: z.int().nonnegative(),
      requestsFrom: z.int().nonnegative(),
    })
    .optional(),
});
export type CaptureData = z.infer<typeof Capture>;

/**
 * A capture in memory: the stored data, plus images of the page with its form
 * fields covered, only when the run asks for the designer's review (ADR-0043).
 */
export type Capture = CaptureData & {
  /** The whole page, on the computer. */
  screenshot?: { png: Buffer; capped: boolean };
  /** WebP, on the two devices the design is judged on. */
  firstScreen?: Buffer;
};
