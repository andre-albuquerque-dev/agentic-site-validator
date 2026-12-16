/**
 * Runs axe-core (the rules engine Lighthouse and Chrome DevTools use) on the
 * page as a capture leaves it, for the dom agent (accessibility; ADR-0002).
 *
 * Only the WCAG 2.0, 2.1 and 2.2 rules at levels A and AA run, never axe's
 * best practices: a finding is a failure of a success criterion. Rules the
 * other checks already judge are off, so a defect is reported once. What axe cannot decide
 * (`incomplete`) is kept as a count for manual review, never as a finding.
 *
 * The script is read from node_modules and evaluated in the page: no request
 * goes out, and nothing in the page changes but a global it removes after.
 */
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import type { Page } from 'playwright';
import { CAPTURE_LIMITS, type Capture } from '../schemas/capture.ts';

/** The WCAG tags axe runs: levels A and AA of WCAG 2.0, 2.1 and 2.2. */
export const AXE_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] as const;
/**
 * Rules other checks already judge, off so a defect is reported once: the dom
 * agent's title, language and names (docs/CHECKS.md, DOM), and target size,
 * which responsive judges on the phones where it matters.
 */
export const AXE_RULES_OFF = [
  'document-title',
  'html-has-lang',
  'html-lang-valid',
  'button-name',
  'link-name',
  'input-button-name',
  'label',
  'select-name',
  'target-size',
] as const;
/** A page so large that axe takes longer than this keeps no result: the cap is recorded instead. */
const AXE_TIMEOUT_MS = 10_000;
/** Elements quoted per rule: enough to find the pattern, bounded for huge pages. */
const TARGETS_PER_RULE = 5;
const SNIPPET_MAX = 200;

let source: string | undefined;
function axeSource(): string {
  source ??= readFileSync(createRequire(import.meta.url).resolve('axe-core/axe.min.js'), 'utf8');
  return source;
}

export type AxeFacts = NonNullable<Capture['axe']>;

interface AxeArgs {
  tags: readonly string[];
  off: readonly string[];
  targets: number;
  snippet: number;
  max: number;
  timeoutMs: number;
}

/** Runs in the page: axe's results, cut to what a report quotes. */
async function runInPage(args: AxeArgs): Promise<AxeFacts | 'timeout'> {
  interface Node {
    target: unknown[];
    html: string;
    failureSummary?: string;
  }
  interface Result {
    id: string;
    impact?: string | null;
    help: string;
    helpUrl: string;
    tags: string[];
    nodes: Node[];
  }
  const g = globalThis as unknown as {
    axe?: { run: (ctx: Document, opts: unknown) => Promise<{ violations: Result[]; incomplete: Result[] }> };
  };
  const axe = g.axe;
  if (!axe) throw new Error('axe-core did not load');
  const options = {
    runOnly: { type: 'tag', values: args.tags },
    rules: Object.fromEntries(args.off.map((id) => [id, { enabled: false }])),
    resultTypes: ['violations', 'incomplete'],
    iframes: false,
    elementRef: false,
    xpath: false,
    ancestry: false,
  };
  const timeout = new Promise<'timeout'>((resolve) =>
    setTimeout(() => {
      resolve('timeout');
    }, args.timeoutMs),
  );
  const results = await Promise.race([axe.run(document, options), timeout]);
  delete g.axe;
  if (results === 'timeout') return results;
  const clip = (s: string, n: number) => s.replace(/\s+/g, ' ').trim().slice(0, n);
  return {
    violations: results.violations.slice(0, args.max).map((r) => ({
      rule: r.id,
      impact:
        r.impact === 'critical' || r.impact === 'serious' || r.impact === 'moderate' ? r.impact : 'minor',
      help: clip(r.help, 200),
      helpUrl: r.helpUrl.split('?')[0]?.slice(0, 300) ?? '',
      criteria: r.tags.flatMap((t) => (/^wcag\d{3,4}$/.test(t) ? [t] : [])),
      count: r.nodes.length,
      targets: r.nodes.slice(0, args.targets).map((n) => ({
        selector: clip(n.target.map(String).join(' '), 300),
        snippet: clip(n.html, args.snippet),
      })),
      ...(r.nodes[0]?.failureSummary ? { summary: clip(r.nodes[0].failureSummary, 300) } : {}),
    })),
    incomplete: results.incomplete.length,
  };
}

/** axe's WCAG A and AA failures on the page, or the cap that stopped it. */
export async function measureAxe(page: Page): Promise<{ axe?: AxeFacts; capsReached: string[] }> {
  await page.evaluate(axeSource());
  const result = await page.evaluate(runInPage, {
    tags: AXE_TAGS,
    off: AXE_RULES_OFF,
    targets: TARGETS_PER_RULE,
    snippet: SNIPPET_MAX,
    max: CAPTURE_LIMITS.axeRules,
    timeoutMs: AXE_TIMEOUT_MS,
  });
  if (result === 'timeout') return { capsReached: ['axe: time'] };
  return { axe: result, capsReached: [] };
}
