/**
 * One lab run (ADR-0025): what the performance agent keeps of a Lighthouse
 * report on one preset. The full report is several megabytes; this keeps the
 * metrics, the LCP element with its subparts and its request chain, the layout
 * shifts and long tasks behind CLS and TBT, and the fixes Lighthouse estimates
 * a saving for. URLs and snippets are redacted before an agent reads them.
 */
import { z } from 'zod';

export const LAB_PRESETS = ['mobile', 'desktop'] as const;
export type LabPreset = (typeof LAB_PRESETS)[number];

/**
 * How long Lighthouse waits for the page to load before it reports what it has.
 * A request whose answer the page never reads keeps it waiting until then, so two
 * runs that wait this long must fit in the agent's time, with room for the rest.
 */
export const LAB_LOAD_TIMEOUT_MS = 30_000;

export const LAB_LIMITS = { text: 300, shifts: 5, longTasks: 5, savings: 8, chain: 10, warnings: 5 } as const;

const Text = z.string().max(LAB_LIMITS.text);
const Ms = z.number().nonnegative();

export const LabRun = z.strictObject({
  preset: z.enum(LAB_PRESETS),
  lighthouseVersion: z.string().max(20),
  /** The machine's CPU calibration (lab-measurement-method): about 1000 to 2000 on desktops. */
  benchmarkIndex: z.number().nonnegative(),
  durationMs: Ms,
  metrics: z.strictObject({
    fcpMs: Ms,
    lcpMs: Ms,
    tbtMs: Ms,
    cls: z.number().nonnegative(),
    speedIndexMs: Ms,
    /** The document's server response, as Lighthouse observed it through the egress proxy. */
    ttfbMs: Ms.optional(),
    /** The Lighthouse performance score, 0 to 100. */
    score: z.number().min(0).max(100),
    transferredBytes: z.int().nonnegative(),
    domNodes: z.int().nonnegative().optional(),
  }),
  lcp: z
    .strictObject({
      selector: Text,
      snippet: Text,
      /** The subparts Lighthouse measured, in ms; a text element has no resource load. */
      subparts: z.strictObject({
        ttfbMs: Ms.optional(),
        loadDelayMs: Ms.optional(),
        loadDurationMs: Ms.optional(),
        renderDelayMs: Ms.optional(),
      }),
      /** For an image: lazy-loaded, given fetchpriority=high, and found in the HTML the server sent. */
      lazy: z.boolean().optional(),
      prioritized: z.boolean().optional(),
      discoverable: z.boolean().optional(),
    })
    .optional(),
  /** The longest chain of requests the page waited on, from the document. */
  chain: z
    .array(z.strictObject({ url: Text, endMs: Ms, bytes: z.int().nonnegative() }))
    .max(LAB_LIMITS.chain),
  shifts: z.array(z.strictObject({ selector: Text, score: z.number().nonnegative() })).max(LAB_LIMITS.shifts),
  longTasks: z.array(z.strictObject({ url: Text, durationMs: Ms })).max(LAB_LIMITS.longTasks),
  /** The fixes Lighthouse estimates a saving for, largest first. */
  savings: z
    .array(
      z.strictObject({
        audit: z.string().max(80),
        title: Text,
        display: Text.optional(),
        lcpMs: Ms.optional(),
        fcpMs: Ms.optional(),
        tbtMs: Ms.optional(),
        cls: z.number().nonnegative().optional(),
      }),
    )
    .max(LAB_LIMITS.savings),
  warnings: z.array(Text).max(LAB_LIMITS.warnings),
  /** Lighthouse could not measure the page: its code and message. */
  error: Text.optional(),
});
export type LabRun = z.infer<typeof LabRun>;
