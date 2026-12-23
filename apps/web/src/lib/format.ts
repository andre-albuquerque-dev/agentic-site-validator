/** Numbers, dates and measures as the app writes them, in the reader's language (DESIGN.md, Words). */
import type { CheckDefinition } from '@agentic-site-validator/engine/catalog';
import type { Copy, Language } from '../i18n/types.ts';
import { SCREENS } from './screens.ts';

const LOCALE: Readonly<Record<Language, string>> = { pt: 'pt-BR', en: 'en-US' };

type Threshold = NonNullable<CheckDefinition['threshold']>;
type Design = NonNullable<CheckDefinition['design']>;

export interface Format {
  number: (value: number, digits?: number) => string;
  /** A share of one, such as 0.35, as a percentage. */
  percent: (share: number) => string;
  duration: (ms: number) => string;
  date: (iso: string) => string;
  dateTime: (iso: string) => string;
  /** US dollars, what Claude charges in; a cent at least. */
  dollars: (amount: number) => string;
  /** A measured value with its unit. */
  measure: (value: number, unit: string) => string;
  /** What a technical criterion accepts. */
  limit: (threshold: Threshold) => string;
  /** What earns a design criterion all its points, on a computer or on a phone. */
  ideal: (criterion: Design, onPhone: boolean) => string;
  /** A screen by its name, or the device Lighthouse stood in for. */
  device: (id: string) => string;
  list: (items: readonly string[]) => string;
}

export function duration(ms: number, number: Format['number']): string {
  if (ms < 1000) return `${number(Math.round(ms))} ms`;
  const seconds = ms / 1000;
  if (seconds < 60) return `${number(seconds, seconds < 10 ? 1 : 0)} s`;
  const minutes = Math.floor(Math.round(seconds) / 60);
  const rest = Math.round(seconds) - minutes * 60;
  return rest === 0 ? `${number(minutes)} min` : `${number(minutes)} min ${number(rest)} s`;
}

const KB = 1000;

/** How each unit the engine measures in is written. */
const WRITTEN: Readonly<Record<string, (value: number, number: Format['number']) => string>> = {
  '%': (value, number) => `${number(value, Math.abs(value) < 10 ? 1 : 0)}%`,
  x: (value, number) => `${number(value, 1)}×`,
  ms: duration,
  px: (value, number) => `${number(value)} px`,
  score: (value, number) => number(value, 2),
  ratio: (value, number) => number(value, 1),
  bytes: (value, number) =>
    value < KB * KB ? `${number(value / KB)} KB` : `${number(value / KB / KB, 1)} MB`,
  count: (value, number) => number(value),
};

/** A design criterion's scale on a computer or on a phone, in the unit its measure is written in. */
export function scaleOf({ unit, scale, phone }: Design, onPhone: boolean): Design['scale'] {
  const { good, poor } = (onPhone ? phone : undefined) ?? scale;
  const by = unit === '%' ? 100 : 1;
  return { good: good * by, poor: poor * by };
}

export function formatOf({ language, ui }: Copy): Format {
  const locale = LOCALE[language];
  const { units } = ui;
  const number: Format['number'] = (value, digits = 0) =>
    value.toLocaleString(locale, { maximumFractionDigits: digits });
  const measure: Format['measure'] = (value, unit) =>
    WRITTEN[unit]?.(value, number) ?? `${number(value, 1)} ${unit}`;
  const lists = new Intl.ListFormat(locale, { type: 'conjunction' });
  const cents = new Intl.NumberFormat(locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return {
    number,
    percent: (share) => `${number(share * 100)}%`,
    duration: (ms) => duration(ms, number),
    date: (iso) => new Date(iso).toLocaleDateString(locale, { dateStyle: 'long' }),
    dateTime: (iso) => new Date(iso).toLocaleString(locale, { dateStyle: 'long', timeStyle: 'short' }),
    dollars: (amount) => units.dollars(cents.format(Math.max(0.01, amount))),
    measure,
    limit: ({ unit, direction, pass }) => {
      if (direction === 'at-least') return units.atLeast(measure(pass, unit));
      return pass === 0 ? units.none : units.upTo(measure(pass, unit));
    },
    ideal: (criterion, onPhone) => {
      const { good, poor } = scaleOf(criterion, onPhone);
      const text = measure(good, criterion.unit);
      if (good > poor) return units.atLeast(text);
      return good === 0 ? units.none : units.upTo(text);
    },
    device: (id) => {
      const screen = SCREENS.find((s) => s.id === id);
      if (screen) return screen.name ?? ui.screen(screen.inches);
      return Object.entries(ui.simulated).find(([device]) => id === `lighthouse:${device}`)?.[1] ?? id;
    },
    list: (items) => lists.format(items),
  };
}

/** A running clock: `0:47`, `12:03`. */
export function clock(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const minutes = Math.floor(total / 60);
  return `${String(minutes)}:${String(total % 60).padStart(2, '0')}`;
}

/** `https://shop.example/product/x?y` as `shop.example/product/x`, for headings. */
export function shortUrl(url: string): string {
  try {
    const parsed = new URL(url);
    const path = parsed.pathname === '/' ? '' : parsed.pathname;
    return `${parsed.host}${path}`;
  } catch {
    return url;
  }
}

/** The reason in one sentence, where the whole explanation is a click away. */
export const firstSentence = (text: string): string => /^.*?[.!?](?=\s|$)/.exec(text)?.[0] ?? text;

/** A sentence's first letter in lower case, to go on after a colon; an acronym keeps its own. */
export function midSentence(text: string): string {
  const [first = '', second = ''] = text;
  return second === second.toUpperCase() && second !== second.toLowerCase()
    ? text
    : first.toLowerCase() + text.slice(1);
}
