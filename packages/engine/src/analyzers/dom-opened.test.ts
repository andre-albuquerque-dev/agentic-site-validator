/**
 * Golden tests: the analyzers of what the safe interactions opened, on
 * captures, without a browser. The states are what capture I read on
 * fixtures/site/dom-interactive-defects.html.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { Capture, type CaptureData } from '../schemas/capture.ts';
import { analyzeDynamicLocators, analyzeSearchSuggestions, appeared } from './dom-opened.ts';

const stored = Capture.parse(
  JSON.parse(
    readFileSync(new URL('../../../../fixtures/captures/clean-desktop.json', import.meta.url), 'utf8'),
  ),
);

type Opened = NonNullable<CaptureData['opened']>;
type Search = NonNullable<Opened['search']>;

const MENU: Opened['states'][number] = {
  label: 'The control "Categorias"',
  elements: [
    {
      tag: 'a',
      selector: '#menu > li:nth-of-type(1) > a',
      role: 'link',
      name: 'Ver mais',
      landmark: 'navigation',
      weakness: 'not-unique',
    },
    {
      tag: 'a',
      selector: '#menu > li:nth-of-type(3) > a',
      role: 'link',
      name: '',
      landmark: 'navigation',
      weakness: 'no-name',
    },
    {
      tag: 'a',
      selector: '#menu > li:nth-of-type(4) > a',
      role: 'link',
      name: 'Ofertas',
      landmark: 'navigation',
      locator: "page.getByRole('link', { name: 'Ofertas', exact: true })",
      via: 'role',
    },
  ],
};

const SUGGESTING: Search = {
  selector: '#q',
  role: 'searchbox',
  name: 'Buscar produtos',
  controlsShown: false,
  options: 0,
  appeared: 2,
};

const capture = (opened: Opened | null, blocked?: CaptureData['blocked']): CaptureData => ({
  ...stored,
  id: 'I',
  ...(opened ? { opened } : {}),
  ...(blocked ? { blocked } : {}),
});

describe('dynamic locators', () => {
  it('gives each control a menu showed without a resilient locator its advice, and says what showed it', () => {
    const analysis = analyzeDynamicLocators(capture({ states: [MENU] }));
    expect(analysis.report.status).toBe('review');
    expect(analysis.findings.map((f) => f.title)).toEqual([
      'No resilient locator for the link "Ver mais": #menu > li:nth-of-type(1) > a',
      'No resilient locator for the link without a name: #menu > li:nth-of-type(3) > a',
    ]);
    expect(analysis.findings[0]?.evidence).toContainEqual({
      kind: 'note',
      text: 'It shows after: The control "Categorias"',
    });
    expect(analysis.findings[1]?.recommendation).toContain("page.getByTestId('nav-unnamed-link')");
    expect(analysis.report.measurements?.map((m) => [m.name, m.value])).toEqual([
      ['controls that showed after an interaction', 3],
      ['with a resilient locator', 1],
    ]);
  });

  it('does not apply when nothing new showed, and is inconclusive without the reading', () => {
    expect(analyzeDynamicLocators(capture({ states: [] })).report.status).toBe('not-applicable');
    expect(analyzeDynamicLocators(capture(null)).report.status).toBe('inconclusive');
    const blocked = { kind: 'challenge' as const, reason: 'a bot check' };
    expect(analyzeDynamicLocators(capture({ states: [MENU] }, blocked)).report.status).toBe('inconclusive');
  });

  it('lists every element with the state that showed it', () => {
    const tab = { label: 'The control "Favoritos"', elements: MENU.elements.slice(0, 1) };
    expect(appeared({ states: [MENU, tab] }).map((a) => a.label)).toEqual([
      'The control "Categorias"',
      'The control "Categorias"',
      'The control "Categorias"',
      'The control "Favoritos"',
    ]);
  });
});

describe('search suggestions', () => {
  it('fails a field whose suggestions show without the combobox pattern, naming what it lacks', () => {
    const analysis = analyzeSearchSuggestions(capture({ states: [], search: SUGGESTING }));
    expect(analysis.report.status).toBe('failed');
    expect(analysis.findings.map((f) => [f.title, f.recommendation])).toEqual([
      [
        'The search field "Buscar produtos" shows suggestions screen readers are not told about: #q',
        'Follow the combobox pattern: add role="combobox" on the field; aria-expanded="true" while the suggestions show; aria-controls naming the list of suggestions.',
      ],
    ]);
  });

  it('asks for options when the list it controls shows none', () => {
    const search = { ...SUGGESTING, role: 'combobox', expanded: 'true', controlsShown: true };
    const analysis = analyzeSearchSuggestions(capture({ states: [], search }));
    expect(analysis.findings[0]?.recommendation).toBe(
      'Follow the combobox pattern: add role="option" on each suggestion, inside a role="listbox".',
    );
  });

  it('passes the full pattern, even when its options are not interactive elements', () => {
    const search = {
      ...SUGGESTING,
      role: 'combobox',
      expanded: 'true',
      controlsShown: true,
      options: 2,
      appeared: 0,
    };
    expect(analyzeSearchSuggestions(capture({ states: [], search })).report.status).toBe('passed');
  });

  it('does not apply without suggestions, and is inconclusive when no term was typed', () => {
    const quiet = { ...SUGGESTING, appeared: 0 };
    expect(analyzeSearchSuggestions(capture({ states: [], search: quiet })).report.status).toBe(
      'not-applicable',
    );
    const untyped = analyzeSearchSuggestions(capture({ states: [] }));
    expect(untyped.report).toMatchObject({
      status: 'inconclusive',
      reason: 'capture I typed no term into a search field',
    });
  });
});
