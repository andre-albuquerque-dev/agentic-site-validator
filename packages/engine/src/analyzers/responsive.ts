/**
 * The analyzers of the responsive agent (docs/CHECKS.md, Responsive;
 * responsive-audit). Each reads one device's capture, never a live page, and
 * judges one check on that device: the agent runs them on every device it
 * covers and joins what each finds. A capture that met an obstacle makes the
 * check inconclusive, never a finding.
 *
 * A layout defect is reported with its likely cause and the fix for it
 * (css-rendering-failures), read from the computed styles the capture kept.
 */
import { requireCheck } from '../checks/catalog.ts';
import type { CaptureData, OverflowKind } from '../schemas/capture.ts';
import type { Evidence } from '../schemas/contract.ts';
import type { Analysis } from './confirm.ts';
import { conclude, inconclusive, notApplicable, note, obstructed, type Problem } from './conclude.ts';

const checks = {
  overflow: requireCheck('responsive.no-horizontal-scroll'),
  viewport: requireCheck('responsive.viewport-meta'),
  zoom: requireCheck('responsive.zoom-allowed'),
  targets: requireCheck('responsive.touch-targets'),
  text: requireCheck('responsive.legible-text'),
  sticky: requireCheck('responsive.sticky-coverage'),
  navigation: requireCheck('responsive.navigation-parity'),
  landscape: requireCheck('responsive.landscape-fits'),
};

/**
 * The document's width and the viewport's are rounded separately, so at a
 * fractional pixel ratio they can differ by 1 px with nothing overflowing.
 */
export const SUBPIXEL_PX = 1;
/** WCAG 2.2 SC 2.5.8: a target's minimum size, and the diameter of the circle of its spacing exception. */
export const MIN_TARGET_PX = 24;
/** A third of a phone's viewport covered is a major obstruction (responsive-audit, Sticky coverage). */
const MAJOR_COVERAGE_PCT = 100 / 3;

type Layout = CaptureData['layout'];
type Target = Layout['interactive'][number];
type Box = Pick<Target, 'x' | 'y' | 'width' | 'height'>;

const selector = (css: string, snippet?: string): Evidence => ({
  kind: 'selector',
  selector: css,
  ...(snippet ? { snippet } : {}),
});

/** How far the page scrolls sideways, in CSS px. */
export function overflowPx(layout: Layout): number {
  const px = Math.round(layout.documentWidth - layout.viewportWidth);
  return px > SUBPIXEL_PX ? px : 0;
}

/** Why each kind of element overflows, and its fix (css-rendering-failures). */
const CAUSES: Readonly<Record<OverflowKind, { why: string; fix: string }>> = {
  text: {
    why: 'text in {el}, such as a long URL or word, cannot break, so it runs past the edge',
    fix: 'Let long words break in {el} with overflow-wrap: anywhere.',
  },
  'no-wrap': {
    why: '{el} may not wrap its text (white-space: nowrap or pre), so it runs past the edge',
    fix: 'Let {el} wrap on small screens, or let it scroll inside its own box with overflow-x: auto.',
  },
  media: {
    why: '{el} keeps its own width, wider than its container',
    fix: 'Give {el} max-width: 100% and height: auto, or put it in a container with overflow-x: auto.',
  },
  'flex-item': {
    why: '{el} is a flex item that cannot shrink below its content, because its min-width is auto',
    fix: 'Add min-width: 0 to {el}, so it shrinks with its container.',
  },
  'grid-item': {
    why: '{el} sits in a grid track that grows with its content, as a 1fr track does',
    fix: "Size the grid's tracks with minmax(0, 1fr) instead of 1fr.",
  },
  'viewport-units': {
    why: "{el} is sized in vw, which counts the scrollbar's width too",
    fix: 'Size {el} with width: 100% instead of 100vw.',
  },
  'min-width': {
    why: '{el} has a min-width wider than its container',
    fix: 'Lower the min-width of {el} below the narrowest screen, or set it only above a breakpoint.',
  },
  width: {
    why: '{el} has a width wider than its container',
    fix: 'Size {el} with max-width: 100% or a relative width instead of a fixed one.',
  },
  position: {
    why: '{el} fits its container, but an offset, a margin or a transform pushes it past the edge',
    fix: 'Keep {el} inside its container, or clip the container with overflow-x: clip.',
  },
};

const fill = (template: string, el: string) => template.replaceAll('{el}', el);

/** The page does not scroll sideways (WCAG 2.2 SC 1.4.10): each element that starts an overflow is a problem. */
export function analyzeOverflow(capture: CaptureData): Analysis {
  const check = checks.overflow;
  const blocked = obstructed(check, capture);
  if (blocked) return blocked;
  const value = overflowPx(capture.layout);
  return conclude(check, capture, { value, problems: overflowProblems(capture.layout) });
}

/** Why the page scrolls sideways: each element that passes the viewport, with its likely cause and fix. */
export function overflowProblems(layout: Layout): Problem[] {
  const value = overflowPx(layout);
  const causes = layout.overflow ?? [];
  return value === 0
    ? []
    : causes.length > 0
      ? causes.map((cause) => {
          const { why, fix } = CAUSES[cause.cause];
          const past = Math.round(cause.right - layout.viewportWidth);
          return {
            title: `The page scrolls sideways: ${cause.selector} is wider than the screen`,
            description: `Likely cause: ${fill(why, cause.selector)}. It ends ${String(past)} px past the ${String(layout.viewportWidth)} px screen.`,
            recommendation: fill(fix, cause.selector),
            evidence: [selector(cause.selector)],
          };
        })
      : [
          {
            title: 'The page scrolls sideways',
            description: `The page is ${String(value)} px wider than the ${String(layout.viewportWidth)} px screen, and no visible element in the flow explains it.`,
            recommendation:
              "Find the element whose right edge passes the screen in the browser's device mode.",
            evidence: [
              note(
                `document ${String(layout.documentWidth)} px, viewport ${String(layout.viewportWidth)} px`,
              ),
            ],
          },
        ];
}

/** The viewport meta tag's directives, by name, lowercased. */
export function viewportDirectives(content: string): Map<string, string> {
  const pairs = content.split(/[,;]/).map((part) => part.split('=').map((s) => s.trim().toLowerCase()));
  return new Map(pairs.filter(([name]) => name).map(([name = '', value = '']) => [name, value]));
}

const META = 'meta[name="viewport"]';

/** Phones lay the page out at the device width: a viewport meta tag with width=device-width. */
export function analyzeViewportMeta(capture: CaptureData): Analysis {
  const check = checks.viewport;
  const blocked = obstructed(check, capture);
  if (blocked) return blocked;
  const content = capture.layout.viewportMeta;
  const width = capture.layout.viewportWidth;
  if (content === undefined) {
    return conclude(check, capture, {
      problems: [
        {
          title: 'The page has no viewport meta tag',
          description: `Phones lay it out at ${String(width)} px and shrink it to the screen, so its text and controls look tiny.`,
          recommendation:
            'Add <meta name="viewport" content="width=device-width, initial-scale=1"> to the head.',
          evidence: [note(`no ${META} in the document`)],
        },
      ],
    });
  }
  const directives = viewportDirectives(content);
  const scale = Number.parseFloat(directives.get('initial-scale') ?? '');
  const fits = directives.get('width') === 'device-width' || (!directives.has('width') && scale >= 1);
  const problem: Problem = {
    title: 'The viewport meta tag does not set width=device-width',
    description: `It says "${content}", so phones lay the page out at ${String(width)} px instead of the screen's width.`,
    recommendation: 'Set the tag to content="width=device-width, initial-scale=1".',
    evidence: [selector(META, content)],
  };
  return conclude(check, capture, { problems: fits ? [] : [problem] });
}

/** What in the viewport meta tag stops zooming to 200%, as axe-core's `meta-viewport` rule reads it. */
export function zoomBlockers(content: string): string[] {
  const directives = viewportDirectives(content);
  const scalable = directives.get('user-scalable');
  const maximum = directives.get('maximum-scale');
  return [
    ...(scalable === 'no' || scalable === '0' ? [`user-scalable=${scalable}`] : []),
    ...(maximum !== undefined && Number.parseFloat(maximum) < 2 ? [`maximum-scale=${maximum}`] : []),
  ];
}

/** Visitors can zoom to 200% (WCAG 2.2 SC 1.4.4). */
export function analyzeZoom(capture: CaptureData): Analysis {
  const check = checks.zoom;
  const blocked = obstructed(check, capture);
  if (blocked) return blocked;
  const content = capture.layout.viewportMeta;
  const blockers = content === undefined ? [] : zoomBlockers(content);
  const problems: Problem[] =
    content === undefined || blockers.length === 0
      ? []
      : [
          {
            title: 'The viewport meta tag stops visitors from zooming',
            description: `It sets ${blockers.join(' and ')}, so browsers that honor it keep visitors from zooming in to 200% to read.`,
            recommendation:
              'Remove user-scalable=no, and any maximum-scale below 2, from the viewport meta tag.',
            evidence: [selector(META, content)],
          },
        ];
  return conclude(check, capture, { problems });
}

const center = (b: Box) => ({ x: b.x + b.width / 2, y: b.y + b.height / 2 });

const inside = (outer: Box, inner: Box) =>
  inner.x >= outer.x &&
  inner.y >= outer.y &&
  inner.x + inner.width <= outer.x + outer.width &&
  inner.y + inner.height <= outer.y + outer.height;

/**
 * The spacing exception of SC 2.5.8 fails: the 24 px circle centred on the
 * target reaches the other target's box or, when the other is undersized
 * too, the other's circle.
 */
function crowds(target: Box, other: Box, otherUndersized: boolean): boolean {
  const c = center(target);
  const dx = Math.max(other.x - c.x, 0, c.x - (other.x + other.width));
  const dy = Math.max(other.y - c.y, 0, c.y - (other.y + other.height));
  if (Math.hypot(dx, dy) < MIN_TARGET_PX / 2) return true;
  const o = center(other);
  return otherUndersized && Math.hypot(c.x - o.x, c.y - o.y) < MIN_TARGET_PX;
}

/**
 * Targets that fail SC 2.5.8: under 24 × 24 CSS px, not inside a sentence,
 * not drawn by the browser, and too close to another target. A target nested
 * in another is the same control, not a neighbour.
 */
export function smallTargets(layout: Layout): Target[] {
  const shown = layout.interactive.filter((t) => !t.hidden);
  const undersized = new Set(
    shown.filter((t) => !t.inline && !t.native && (t.width < MIN_TARGET_PX || t.height < MIN_TARGET_PX)),
  );
  return [...undersized].filter((t) =>
    shown.some((o) => o !== t && !inside(t, o) && !inside(o, t) && crowds(t, o, undersized.has(o))),
  );
}

/** Touch targets are large enough, or spaced enough, for a finger (WCAG 2.2 SC 2.5.8). */
export function analyzeTouchTargets(capture: CaptureData): Analysis {
  const check = checks.targets;
  const blocked = obstructed(check, capture);
  if (blocked) return blocked;
  const small = smallTargets(capture.layout);
  const problems = small.map((t): Problem => {
    const label = t.selector ?? `${t.tag} "${t.name}"`;
    const size = `${String(Math.round(t.width))} × ${String(Math.round(t.height))}`;
    return {
      title: `Touch target too small: ${label}`,
      description: `It measures ${size} CSS px, under 24 × 24, and another target is close enough that a tap can hit the wrong one. WCAG exempts it if the page offers the same action through a larger control.`,
      recommendation: `Make ${label} at least 24 × 24 CSS px with padding or min-width and min-height, or keep 24 px clear around it; 44 to 48 px is comfortable for a finger.`,
      evidence: [t.selector ? selector(t.selector, t.name || undefined) : note(label)],
    };
  });
  return conclude(check, capture, { value: small.length, problems });
}

/** Most of the visible text is at least 12 px (a heuristic: no WCAG rule sets a minimum size). */
export function analyzeLegibleText(capture: CaptureData): Analysis {
  const check = checks.text;
  const blocked = obstructed(check, capture);
  if (blocked) return blocked;
  const sizes = capture.layout.textSizes;
  if (!sizes) return inconclusive(check, capture, `capture ${capture.id} did not measure its text`);
  if (sizes.chars === 0) return notApplicable(check, capture, 'the page shows no text');
  const value = Math.round((sizes.smallChars / sizes.chars) * 1000) / 10;
  const limit = check.threshold?.pass ?? 0;
  return conclude(check, capture, { value, problems: value <= limit ? [] : [smallText(sizes, value)] });
}

/** The finding for small text; a page shrunk to fit the screen is told to stop shrinking first. */
function smallText(sizes: NonNullable<CaptureData['layout']['textSizes']>, value: number): Problem {
  const scale = sizes.scale ?? 1;
  const shrunk = scale < 1;
  return {
    title: 'Most of the text is smaller than 12 px',
    description: `${String(value)}% of the visible text shows below 12 px, down to ${String(sizes.smallestPx ?? 0)} px: on a phone it is hard to read without zooming.${shrunk ? ` The page is shrunk to ${String(Math.round(scale * 100))}% to fit the screen.` : ''}`,
    recommendation: shrunk
      ? 'Add <meta name="viewport" content="width=device-width, initial-scale=1"> so the page is not shrunk, then keep body text at 16 px and small print at 12 px or more.'
      : 'Set body text to 16 px, and keep small print at 12 px or more.',
    evidence: sizes.samples.map((x) => selector(x.selector, `${String(x.fontSizePx)} px`)),
  };
}

/** Fixed and sticky elements leave most of a phone's screen to the content while it scrolls. */
export function analyzeStickyCoverage(capture: CaptureData): Analysis {
  const check = checks.sticky;
  const blocked = obstructed(check, capture);
  if (blocked) return blocked;
  const sticky = capture.layout.sticky;
  if (!sticky) {
    return inconclusive(
      check,
      capture,
      `capture ${capture.id} measures sticky coverage on touch devices only`,
    );
  }
  const value = sticky.maxCoveragePct;
  const covering = sticky.elements.slice(0, 3);
  const problems: Problem[] =
    value <= (check.threshold?.pass ?? 0) || covering.length === 0
      ? []
      : [
          {
            title: 'Fixed and sticky elements cover much of the screen while scrolling',
            description: `${covering.map((e) => e.selector).join(', ')} ${covering.length === 1 ? 'covers' : 'cover'} ${String(value)}% of the screen ${String(Math.round(sticky.scrollY))} px down the page.`,
            recommendation:
              'Make them smaller on phones, hide them while the visitor scrolls down, or let them scroll away with the page.',
            evidence: covering.map((e) => selector(e.selector, e.position)),
            ...(value >= MAJOR_COVERAGE_PCT ? { severity: 'major' as const } : {}),
          },
        ];
  return conclude(check, capture, { value, problems });
}

type NavigationLink = NonNullable<Layout['navigation']>[number];

/** What a phone's navigation reached (responsive-audit, Navigation parity). */
export interface NavigationRun {
  /** The destinations the desktop navigation shows. */
  desktop: readonly NavigationLink[];
  /** Where the phone's links lead: those shown at load, and those its menu showed once open. */
  reached: readonly string[];
  /** The names of the controls the phone's own navigation shows, tabs included (`navigationControls`). */
  controls?: readonly string[];
  /** The menu toggle that was opened, by selector. */
  toggle?: string;
  /** Why the menu toggle was not opened, when the executor refused or failed it. */
  notOpened?: string;
}

const byName = (name: string) => name.toLowerCase().replace(/\s+/g, ' ').trim();

/**
 * `responsive.navigation-parity`: the share of the desktop navigation's
 * destinations a phone reaches, shown at load or behind its menu, by where a
 * link leads or by the name of a control in the phone's own navigation. When
 * the menu could not be opened, the destinations behind it are unknown: the
 * check is inconclusive rather than a finding.
 *
 * A phone with no menu that still reaches some of them, through a tab bar or
 * an account hub, navigates its own way and may place the others one level
 * deeper, where a run cannot follow: the gap goes to review. A phone that
 * reaches none, or misses some with its menu open, fails.
 */
export function analyzeNavigationParity(capture: CaptureData, run: NavigationRun): Analysis {
  const check = checks.navigation;
  const blocked = obstructed(check, capture);
  if (blocked) return blocked;
  if (run.desktop.length === 0) return notApplicable(check, capture, 'the desktop navigation shows no links');
  const reached = new Set(run.reached);
  const names = new Set((run.controls ?? []).map(byName));
  const missing = run.desktop.filter(
    (link) => !reached.has(link.to) && !(link.name !== '' && names.has(byName(link.name))),
  );
  if (missing.length > 0 && run.notOpened !== undefined) {
    return inconclusive(check, capture, `the menu was not opened: ${run.notOpened}`);
  }
  const value = Math.round(((run.desktop.length - missing.length) / run.desktop.length) * 100);
  // It reaches some of them without a menu: the phone navigates its own way.
  const ownNavigation = run.toggle === undefined && missing.length < run.desktop.length;
  const where = run.toggle
    ? `, even with the menu ${run.toggle} open`
    : ownNavigation
      ? '; the phone has a navigation of its own, where it may sit one level deeper'
      : ', and no menu toggle was found';
  const problems = missing.map((link): Problem => ({
    title: `The navigation on phones does not reach "${link.name || link.to}"`,
    description: `The desktop navigation links to ${link.to}; on this phone that link does not show${where}.`,
    recommendation: 'Offer the link in the mobile menu, or keep it in the navigation on small screens.',
    evidence: [note(`${link.name}: ${link.to}`)],
  }));
  const judged = ownNavigation
    ? { ...check, oracle: { ...check.oracle, kind: 'heuristic' as const } }
    : check;
  return conclude(judged, capture, {
    value,
    problems,
    measurements: [{ name: 'desktop destinations', value: run.desktop.length, unit: 'count' }],
  });
}

/** `responsive.landscape-fits`: the page turned to landscape, read as a capture: no sideways scroll. */
export function analyzeLandscape(capture: CaptureData): Analysis {
  const check = checks.landscape;
  const blocked = obstructed(check, capture);
  if (blocked) return blocked;
  const problems = overflowProblems(capture.layout).map((p) => ({
    ...p,
    title: `In landscape, ${p.title.charAt(0).toLowerCase()}${p.title.slice(1)}`,
  }));
  return conclude(check, capture, { value: overflowPx(capture.layout), problems });
}
