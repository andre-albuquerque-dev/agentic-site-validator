/**
 * A capture (ADR-0018): one load of the page under one device profile,
 * recorded once and read by every agent that needs that state. It keeps
 * metadata and a redacted snapshot, never response bodies or form values, and
 * every list has a cap. A capture can be stored as JSON and read back, so
 * analyzers run in golden tests without a browser; the masked screenshot is
 * the one part kept only in memory. Cookies are kept by name and flags, never
 * values, and an API response only by what its body showed.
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
        }),
      )
      .max(CAPTURE_LIMITS.images),
    interactive: z
      .array(z.strictObject({ tag: z.string(), role: z.string().optional(), name: Text, ...Box }))
      .max(CAPTURE_LIMITS.interactive),
  }),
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

/** A capture in memory: the stored data plus the masked full-page screenshot. */
export type Capture = CaptureData & { screenshot?: { png: Buffer; capped: boolean } };
