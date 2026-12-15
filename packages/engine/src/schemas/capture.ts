/**
 * A capture (ADR-0018): one load of the page under one device profile,
 * recorded once and read by every agent that needs that state. It keeps
 * metadata and a redacted snapshot, never response bodies or form values, and
 * every list has a cap. A capture can be stored as JSON and read back, so
 * analyzers run in golden tests without a browser; the masked screenshot is
 * the one part kept only in memory.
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
});
export type CapturedRequest = z.infer<typeof CapturedRequest>;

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
