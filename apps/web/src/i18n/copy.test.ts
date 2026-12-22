/** Both languages say everything: every criterion, source and number has its words (ADR-0044). */
import { CHECKS } from '@agentic-site-validator/engine/catalog';
import { describe, expect, it } from 'vitest';
import { ROLES } from '../lib/fixed-by.ts';
import { copy as en } from './copy.en.ts';
import { copy as pt } from './copy.pt.ts';
import { preferredLanguage } from './language.ts';
import { SOURCE_KINDS } from './sources.ts';

const IDS = CHECKS.map((c) => c.id);
const CITED = [
  ...new Set(CHECKS.flatMap(({ oracle }) => ('reference' in oracle ? [oracle.reference.source] : []))),
];
const sorted = (names: Iterable<string>) => [...names].sort();

/** Every text of a tree with the path to it; a function counts as one, by its number of values. */
function leaves(node: unknown, path = ''): [path: string, leaf: unknown][] {
  if (typeof node !== 'object' || node === null) return [[path, node]];
  return Object.entries(node).flatMap(([key, value]) => leaves(value, `${path}.${key}`));
}

describe.each([
  ['Portuguese', pt],
  ['English', en],
])('the words in %s', (_, { ui, checks, sources }) => {
  it('explain every criterion of the catalog, and no other', () => {
    expect(sorted(Object.keys(checks))).toEqual(sorted(IDS));
    for (const [id, words] of Object.entries(checks))
      for (const text of [words.name, words.problem, words.why, words.fix])
        expect(text.trim(), id).not.toBe('');
  });

  it('name what each criterion with a number measures, and only those', () => {
    const measured = CHECKS.filter((c) => c.threshold ?? c.design).map((c) => c.id);
    const named = Object.entries(checks).flatMap(([id, words]) => (words.measure ? [id] : []));
    expect(sorted(named)).toEqual(sorted(measured));
  });

  it('say what every source the criteria cite is', () => {
    expect(sorted(Object.keys(sources))).toEqual(sorted(CITED));
  });

  it('leave no text of the screens empty', () => {
    const empty = leaves(ui).filter(([, leaf]) => typeof leaf === 'string' && leaf.trim() === '');
    expect(empty).toEqual([]);
  });

  it('write a problem as a headline, so that it can follow a colon', () => {
    const ended = Object.entries(checks).filter(([, { problem }]) => /[.!?:]$/.test(problem));
    expect(ended).toEqual([]);
  });
});

it('gives both languages the same screens, lists of the same length included', () => {
  const paths = (ui: unknown) => leaves(ui).map(([path]) => path);
  expect(paths(en.ui)).toEqual(paths(pt.ui));
});

it('sorts every cited source by who stands behind it', () => {
  expect(sorted(Object.keys(SOURCE_KINDS))).toEqual(sorted(CITED));
});

it('names who fixes a criterion only for criteria that exist', () => {
  expect(Object.keys(ROLES).filter((id) => !IDS.includes(id))).toEqual([]);
});

it('opens in what the visitor chose, then in the browser’s language, then in English', () => {
  expect(preferredLanguage('en', ['pt-BR'])).toBe('en');
  expect(preferredLanguage(null, ['pt-PT', 'en'])).toBe('pt');
  expect(preferredLanguage(null, ['fr-FR', 'en-GB'])).toBe('en');
  expect(preferredLanguage('xx', ['fr'])).toBe('en');
  expect(preferredLanguage(null, [])).toBe('en');
});
