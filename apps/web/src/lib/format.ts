/** Words and numbers as the report shows them (results-communication: plain words, units always). */
import type { CheckStatus, SpecialistId } from '@agentic-site-validator/engine';

export function duration(ms: number): string {
  if (ms < 1000) return `${Math.round(ms)} ms`;
  const seconds = ms / 1000;
  if (seconds < 60) return `${seconds < 10 ? seconds.toFixed(1) : Math.round(seconds)} s`;
  const minutes = Math.floor(seconds / 60);
  const rest = Math.round(seconds - minutes * 60);
  return rest === 0 ? `${minutes} min` : `${minutes} min ${rest} s`;
}

/** A running clock: `0:47`, `12:03`. */
export function clock(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const minutes = Math.floor(total / 60);
  return `${minutes}:${String(total % 60).padStart(2, '0')}`;
}

export function dateTime(iso: string): string {
  return new Date(iso).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' });
}

export function percent(value: number | null): string {
  return value === null ? 'n/a' : `${Math.round(value * 100)}%`;
}

export const STATUS_LABEL: Record<CheckStatus, string> = {
  passed: 'Passed',
  failed: 'Failed',
  review: 'Review',
  inconclusive: 'Inconclusive',
  'not-applicable': 'Not applicable',
};

export const AREA_LABEL: Record<SpecialistId, string> = {
  visual: 'Visual',
  responsive: 'Responsive',
  dom: 'DOM and testability',
  console: 'Console',
  network: 'Network',
  performance: 'Performance',
};

export const CONCURRENCY_LABEL = {
  'shared-load': 'Shares the page loads',
  'own-context': 'Own browser context',
  exclusive: 'Runs alone, last',
} as const;

/** `https://shop.example/product/x?y` → `shop.example/product/x`, for headings. */
export function shortUrl(url: string): string {
  try {
    const parsed = new URL(url);
    const path = parsed.pathname === '/' ? '' : parsed.pathname;
    return `${parsed.host}${path}`;
  } catch {
    return url;
  }
}

/** `desktop-24` → `24″ screen`, from the device matrix (docs/DEVICES.md). */
export const DEVICE_LABEL: Record<string, { name: string; engine: string }> = {
  'galaxy-s25': { name: 'Galaxy S25', engine: 'Chromium' },
  'galaxy-s25-ultra': { name: 'Galaxy S25 Ultra', engine: 'Chromium' },
  'ipad-air-5': { name: 'iPad Air (5th gen)', engine: 'WebKit' },
  'iphone-17': { name: 'iPhone 17', engine: 'WebKit' },
  'iphone-16-pro-max': { name: 'iPhone 16 Pro Max', engine: 'WebKit' },
  'desktop-19': { name: '19″ screen', engine: 'Chromium' },
  'desktop-24': { name: '24″ screen', engine: 'Chromium' },
  'desktop-32': { name: '32″ screen', engine: 'Chromium' },
};

export const DEVICE_ORDER = Object.keys(DEVICE_LABEL);

export function deviceName(id: string): string {
  return DEVICE_LABEL[id]?.name ?? id;
}
