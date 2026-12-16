/**
 * performance.media-weight on a capture (stage 8b): each image the page
 * loaded, with its natural and rendered size from the layout and its bytes
 * and type from the request that fetched it. No new load: capture A on the
 * desktop, and the phone capture other agents take.
 *
 * Only images of 20 KB or more count, and an oversized one only when the
 * pixels it wastes weigh 20 KB or more: smaller savings are noise on any
 * real page, and reporting them would bury the ones that matter.
 */
import { DEVICES, type DeviceId, type DeviceProfile } from '../browser/devices.ts';
import { requireCheck } from '../checks/catalog.ts';
import type { CaptureData } from '../schemas/capture.ts';
import type { Evidence } from '../schemas/contract.ts';
import type { Analysis } from './confirm.ts';
import { conclude, notApplicable, type Problem } from './conclude.ts';

const checks = {
  size: requireCheck('performance.image-size'),
  format: requireCheck('performance.image-format'),
  offscreen: requireCheck('performance.offscreen-images'),
};

/** The least an image, or what it wastes, must weigh to be reported. */
export const MIN_IMAGE_BYTES = 20 * 1024;
/** How many screens below the top an image must start to count as far below the fold. */
export const FAR_BELOW_SCREENS = 2;

const KB = (bytes: number) => `${String(Math.round(bytes / 1024))} KB`;

export interface WeighedImage {
  url: string;
  selector?: string;
  bytes: number;
  type: string;
  naturalWidth: number;
  naturalHeight: number;
  width: number;
  height: number;
  y: number;
  lazy: boolean;
}

/** The type the response declared, or else the one the URL's extension implies. */
function typeOf(url: string, declared: string | undefined): string {
  if (declared) return declared.split(';')[0]?.trim().toLowerCase() ?? '';
  const ext = /\.(\w+)(?:[?#]|$)/.exec(url)?.[1]?.toLowerCase() ?? '';
  const byExt: Record<string, string> = {
    jpg: 'image/jpeg',
    jpeg: 'image/jpeg',
    png: 'image/png',
    gif: 'image/gif',
    webp: 'image/webp',
    avif: 'image/avif',
    svg: 'image/svg+xml',
  };
  return byExt[ext] ?? '';
}

type LaidOutImage = CaptureData['layout']['images'][number];

/** An image the page loaded and shows at a size. */
const shown = (img: LaidOutImage) =>
  !img.hidden && img.complete && img.naturalWidth > 0 && img.width > 0 && img.height > 0;

/** The images the page loaded and showed, each once, with the bytes its request carried. */
export function weighImages(capture: CaptureData): WeighedImage[] {
  const bytesOf = new Map(
    capture.requests
      .filter((r) => r.bodyBytes !== undefined && r.status !== undefined && r.status < 400)
      .map((r) => [r.url, r] as const),
  );
  const seen = new Set<string>();
  const images: WeighedImage[] = [];
  for (const img of capture.layout.images) {
    const request = bytesOf.get(img.src);
    if (!request || seen.has(img.src) || !shown(img)) continue;
    seen.add(img.src);
    images.push({
      url: img.src,
      ...(img.selector ? { selector: img.selector } : {}),
      bytes: request.bodyBytes ?? 0,
      type: typeOf(img.src, request.headers?.['content-type']),
      naturalWidth: img.naturalWidth,
      naturalHeight: img.naturalHeight,
      width: img.width,
      height: img.height,
      y: img.y,
      lazy: img.lazy !== undefined,
    });
  }
  return images;
}

const at = (image: WeighedImage): Evidence[] => [
  ...(image.selector ? [{ kind: 'selector' as const, selector: image.selector }] : []),
  { kind: 'request', method: 'GET', url: image.url, resourceType: 'image' },
];

/** The bytes spent on pixels the screen cannot show, as Lighthouse estimates them: by area. */
export function wastedBytes(image: WeighedImage, pixelRatio: number): number {
  const shown = image.width * pixelRatio * (image.height * pixelRatio);
  const natural = image.naturalWidth * image.naturalHeight;
  return natural > shown ? Math.round(image.bytes * (1 - shown / natural)) : 0;
}

const deviceOf = (capture: CaptureData): DeviceProfile | undefined => DEVICES[capture.device as DeviceId];
const sourceOf = (capture: CaptureData) => ({ id: capture.id, device: capture.device });
const byWeight = (a: { weight: number }, b: { weight: number }) => b.weight - a.weight;

export function analyzeImageSize(capture: CaptureData): Analysis {
  const ratio = deviceOf(capture)?.deviceScaleFactor ?? 1;
  const images = weighImages(capture);
  if (images.length === 0)
    return notApplicable(checks.size, sourceOf(capture), 'the page shows no image it loaded');
  const oversized = images
    .map((image) => ({ image, weight: wastedBytes(image, ratio) }))
    .filter(({ weight }) => weight >= MIN_IMAGE_BYTES)
    .sort(byWeight);
  const problems = oversized.map(({ image, weight }): Problem => ({
    title: `An image is sent far larger than it shows: ${image.selector ?? image.url}`,
    description: `It is ${String(image.naturalWidth)}×${String(image.naturalHeight)} pixels and shows at ${String(Math.round(image.width))}×${String(Math.round(image.height))} on a screen with ${String(ratio)} pixels per CSS pixel, so about ${KB(weight)} of its ${KB(image.bytes)} are never seen.`,
    recommendation:
      'Serve it at the size it shows: list a few widths in srcset with a sizes attribute, so each screen downloads the one it needs.',
    evidence: at(image),
  }));
  return conclude(checks.size, sourceOf(capture), {
    problems,
    measurements: [
      {
        name: 'wasted bytes',
        value: Math.round(oversized.reduce((sum, o) => sum + o.weight, 0) / 1024),
        unit: 'KB',
      },
    ],
  });
}

const LEGACY = new Set(['image/jpeg', 'image/png', 'image/gif']);

export function analyzeImageFormat(capture: CaptureData): Analysis {
  const images = weighImages(capture);
  if (images.length === 0)
    return notApplicable(checks.format, sourceOf(capture), 'the page shows no image it loaded');
  const heavy = images
    .filter((image) => LEGACY.has(image.type) && image.bytes >= MIN_IMAGE_BYTES)
    .map((image) => ({ image, weight: image.bytes }))
    .sort(byWeight);
  const problems = heavy.map(({ image }): Problem => ({
    title: `A heavy image is sent as ${image.type.replace('image/', '').toUpperCase()}: ${image.selector ?? image.url}`,
    description: `It weighs ${KB(image.bytes)}. WebP and AVIF carry the same picture in fewer bytes, often a quarter to a half fewer, and every current browser shows them.`,
    recommendation:
      'Serve it as AVIF or WebP, with a <picture> fallback if you still support very old browsers; most image CDNs do this from the Accept header.',
    evidence: at(image),
  }));
  return conclude(checks.format, sourceOf(capture), {
    problems,
    measurements: [{ name: 'heavy legacy-format images', value: heavy.length, unit: 'count' }],
  });
}

export function analyzeOffscreenImages(capture: CaptureData): Analysis {
  const screen = deviceOf(capture)?.viewport.height ?? 800;
  const images = weighImages(capture);
  if (images.length === 0) {
    return notApplicable(checks.offscreen, sourceOf(capture), 'the page shows no image it loaded');
  }
  const eager = images
    .filter((image) => !image.lazy && image.y >= FAR_BELOW_SCREENS * screen && image.bytes >= MIN_IMAGE_BYTES)
    .map((image) => ({ image, weight: image.bytes }))
    .sort(byWeight);
  const problems = eager.map(({ image }): Problem => ({
    title: `A heavy image far below the fold loads with the page: ${image.selector ?? image.url}`,
    description: `It starts ${String(Math.round(image.y / screen))} screens down and weighs ${KB(image.bytes)}, downloaded while the first screen is still loading, though many visitors never scroll that far.`,
    recommendation:
      'Add loading="lazy" to it, with its width and height, so it loads as the visitor scrolls near it.',
    evidence: at(image),
  }));
  return conclude(checks.offscreen, sourceOf(capture), {
    problems,
    measurements: [{ name: 'eager images far below the fold', value: eager.length, unit: 'count' }],
  });
}
