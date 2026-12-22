/**
 * The eight screens a page is opened on (docs/DEVICES.md), in the engine's
 * order, from the smallest phone of each maker to the largest monitor. A test
 * keeps them in step with the engine's own table.
 */
export type Screen = {
  id: string;
  /** In CSS pixels. */
  width: number;
  height: number;
  /** The browser engine it stands for. */
  browser: 'Chromium' | 'WebKit';
} & (
  | { name: string; inches?: undefined }
  | { name?: undefined; /** A monitor is named by its size. */ inches: number }
);

export const SCREENS: readonly Screen[] = [
  { id: 'galaxy-s25', name: 'Galaxy S25', width: 360, height: 780, browser: 'Chromium' },
  { id: 'galaxy-s25-ultra', name: 'Galaxy S25 Ultra', width: 412, height: 891, browser: 'Chromium' },
  { id: 'ipad-air-5', name: 'iPad Air', width: 820, height: 1180, browser: 'WebKit' },
  { id: 'iphone-17', name: 'iPhone 17', width: 402, height: 681, browser: 'WebKit' },
  { id: 'iphone-16-pro-max', name: 'iPhone 16 Pro Max', width: 440, height: 763, browser: 'WebKit' },
  { id: 'desktop-19', inches: 19, width: 1366, height: 768, browser: 'Chromium' },
  { id: 'desktop-24', inches: 24, width: 1920, height: 1080, browser: 'Chromium' },
  { id: 'desktop-32', inches: 32, width: 2560, height: 1440, browser: 'Chromium' },
];

/** The phone the design is judged on; the computer is the 24-inch monitor. */
export const PHONE = 'galaxy-s25';
