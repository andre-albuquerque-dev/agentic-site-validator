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
} as const;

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
});
export type CapturedRequest = z.infer<typeof CapturedRequest>;

const Box = { x: z.number(), y: z.number(), width: z.number(), height: z.number() };

export const Capture = z.strictObject({
  /** `A` (reconnaissance), `B` (reproduction) or `device:<id>`. */
  id: z.string().regex(/^(A|B|device:[a-z0-9-]+)$/),
  device: z.string(),
  url: z.string(),
  finalUrl: z.string(),
  status: z.int().optional(),
  /** The main document's `Retry-After`, as sent. */
  retryAfter: z.string().optional(),
  /** The main document's response headers, without cookies. */
  headers: z.record(z.string(), z.string()),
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
  pageErrors: z.array(z.strictObject({ message: Text })).max(CAPTURE_LIMITS.pageErrors),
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
    domContentLoadedMs: z.number().optional(),
    loadMs: z.number().optional(),
    firstContentfulPaintMs: z.number().optional(),
    largestContentfulPaintMs: z.number().optional(),
    cumulativeLayoutShift: z.number().optional(),
  }),
  /** The caps this capture reached, such as `requests` or `screenshot`. */
  capsReached: z.array(z.string()),
});
export type CaptureData = z.infer<typeof Capture>;

/** A capture in memory: the stored data plus the masked full-page screenshot. */
export type Capture = CaptureData & { screenshot?: { png: Buffer; capped: boolean } };
