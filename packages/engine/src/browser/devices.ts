/**
 * The device matrix (docs/DEVICES.md): eight profiles, each built from an
 * upstream Playwright descriptor so the user agent and engine come from
 * Playwright, with the viewport and pixel ratio the matrix documents.
 * A test keeps this table and the documentation in step.
 */
import { devices } from 'playwright';

export const DEVICE_IDS = [
  'galaxy-s25',
  'galaxy-s25-ultra',
  'ipad-air-5',
  'iphone-17',
  'iphone-16-pro-max',
  'desktop-19',
  'desktop-24',
  'desktop-32',
] as const;
export type DeviceId = (typeof DEVICE_IDS)[number];

export type BrowserEngine = 'chromium' | 'webkit';

export interface Size {
  width: number;
  height: number;
}

export interface DeviceProfile {
  id: DeviceId;
  name: string;
  engine: BrowserEngine;
  viewport: Size;
  /** What `window.screen` reports; the viewport too, unless the descriptor subtracts browser toolbars. */
  screen: Size;
  deviceScaleFactor: number;
  isMobile: boolean;
  hasTouch: boolean;
  userAgent: string;
}

type Row = readonly [
  id: DeviceId,
  name: string,
  descriptor: string,
  width: number,
  height: number,
  dpr: number,
];

const MATRIX: readonly Row[] = [
  ['galaxy-s25', 'Samsung Galaxy S25', 'Galaxy S24', 360, 780, 3],
  ['galaxy-s25-ultra', 'Samsung Galaxy S25 Ultra', 'Galaxy S24', 412, 891, 3.5],
  ['ipad-air-5', 'Apple iPad Air (5th generation)', 'iPad (gen 11)', 820, 1180, 2],
  ['iphone-17', 'Apple iPhone 17', 'iPhone 17', 402, 681, 3],
  ['iphone-16-pro-max', 'Apple iPhone 16 Pro Max', 'iPhone 16 Pro Max', 440, 763, 3],
  ['desktop-19', '19" monitor', 'Desktop Chrome', 1366, 768, 1],
  ['desktop-24', '24" monitor', 'Desktop Chrome', 1920, 1080, 1],
  ['desktop-32', '32" monitor', 'Desktop Chrome', 2560, 1440, 1],
];

function toProfile([id, name, descriptorName, width, height, dpr]: Row): DeviceProfile {
  // Playwright's type omits `screen`, which its iPhone descriptors set.
  const descriptor = devices[descriptorName] as ((typeof devices)[string] & { screen?: Size }) | undefined;
  if (!descriptor) throw new Error(`Playwright has no "${descriptorName}" device descriptor`);
  const viewport = { width, height };
  const upstream = descriptor.viewport;
  const unchanged = upstream.width === width && upstream.height === height;
  return {
    id,
    name,
    engine: descriptor.defaultBrowserType === 'webkit' ? 'webkit' : 'chromium',
    viewport,
    screen: unchanged && descriptor.screen ? descriptor.screen : viewport,
    deviceScaleFactor: dpr,
    isMobile: descriptor.isMobile,
    hasTouch: descriptor.hasTouch,
    userAgent: descriptor.userAgent,
  };
}

export const DEVICES: Readonly<Record<DeviceId, DeviceProfile>> = Object.fromEntries(
  MATRIX.map((row) => [row[0], toProfile(row)]),
) as Record<DeviceId, DeviceProfile>;

/** The profile the shared desktop page load uses (ADR-0015). */
export const DESKTOP: DeviceProfile = DEVICES['desktop-24'];
/**
 * The computer and the phone a page's design is judged on (ADR-0043): the
 * most common size of each kind.
 */
export const PHONE: DeviceProfile = DEVICES['galaxy-s25'];
export const SHOWCASE: readonly DeviceId[] = [DESKTOP.id, PHONE.id];
