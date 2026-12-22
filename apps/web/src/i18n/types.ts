/** The words of the app, in each of its languages (ADR-0044). */
import type { pt } from './pt.ts';

export const LANGUAGES = ['pt', 'en'] as const;
export type Language = (typeof LANGUAGES)[number];

/** One criterion, told to who visits a site and to who looks after it. */
export interface CheckCopy {
  /** What it looks at, for a list of what was evaluated. */
  name: string;
  /** What is wrong, as a headline. */
  problem: string;
  /** What it does to the visitor, and why it matters. */
  why: string;
  fix: string;
  /** What its number counts, for criteria that measure one. */
  measure?: string;
}

/** A statement about people or business, with who says so. */
export interface Fact {
  text: string;
  source: string;
  url: string;
}

export type Ui = typeof pt;

export interface Copy {
  language: Language;
  ui: Ui;
  checks: Readonly<Record<string, CheckCopy>>;
  sources: Readonly<Record<string, string>>;
}
