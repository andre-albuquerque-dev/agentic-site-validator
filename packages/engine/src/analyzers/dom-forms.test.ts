/**
 * Golden tests: the form analyzers on captures, without a browser. The fields
 * are what the capture read from fixtures/site/dom-interactive-defects.html;
 * a field with no name at all is dom.accessible-names' defect, never theirs.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { Capture, type CaptureData } from '../schemas/capture.ts';
import {
  analyzeInputPurpose,
  analyzeRequiredFields,
  analyzeVisibleLabels,
  purposeOf,
  unlabeled,
} from './dom-forms.ts';

const stored = Capture.parse(
  JSON.parse(
    readFileSync(new URL('../../../../fixtures/captures/clean-desktop.json', import.meta.url), 'utf8'),
  ),
);

type Field = NonNullable<CaptureData['forms']>['fields'][number];

const field = (over: Partial<Field>): Field => ({
  selector: '#f',
  type: 'text',
  name: 'Field',
  nameFrom: 'label',
  required: false,
  markedRequired: false,
  hint: '',
  ...over,
});

const NAME = field({
  selector: 'form > input:nth-of-type(1)',
  name: 'Seu nome',
  nameFrom: 'placeholder',
  hint: 'nome  seu nome',
});
const EMAIL = field({
  selector: '#email',
  name: 'E-mail *',
  markedRequired: true,
  hint: 'email email e-mail *',
});
const TEL = field({
  selector: '#tel',
  type: 'tel',
  name: 'Telefone',
  autocomplete: 'tel',
  required: true,
  hint: 'tel tel telefone',
});
const CEP = field({ selector: '#cep', name: 'CEP', hint: 'cep cep cep' });
const MESSAGE = field({ selector: '#msg', type: 'textarea', name: 'Mensagem', hint: 'msg msg mensagem' });
const DEFECTS = [NAME, EMAIL, TEL, CEP, MESSAGE];

const capture = (fields: Field[] | null, blocked?: CaptureData['blocked']): CaptureData => ({
  ...stored,
  ...(fields ? { forms: { fields, total: fields.length } } : {}),
  ...(blocked ? { blocked } : {}),
});

const titles = (analysis: { findings: { title: string }[] }) => analysis.findings.map((f) => f.title);

describe('visible labels', () => {
  it('reports a field named only by its placeholder or its title, and leaves a nameless one to accessible names', () => {
    const tooltip = field({ selector: '#t', name: 'Cupom', nameFrom: 'title' });
    const nameless = field({ selector: '#n', name: '', nameFrom: 'none' });
    const analysis = analyzeVisibleLabels(capture([...DEFECTS, tooltip, nameless]));
    expect(analysis.report.status).toBe('review');
    expect(titles(analysis)).toEqual([
      'The field "Seu nome" has only a placeholder for a label: form > input:nth-of-type(1)',
      'The field "Cupom" has only a tooltip for a label: #t',
    ]);
    expect(analysis.findings[0]?.recommendation).toContain("page.getByLabel('Seu nome')");
    expect(analysis.findings[1]?.description).toContain('only on hover');
    expect(unlabeled({ fields: [NAME, tooltip, nameless], total: 3 })).toEqual([NAME, tooltip]);
  });

  it('passes when every field has a label, and does not apply without fields', () => {
    expect(analyzeVisibleLabels(capture([EMAIL, TEL])).report.status).toBe('passed');
    expect(analyzeVisibleLabels(capture([])).report.status).toBe('not-applicable');
  });

  it('is inconclusive without the fields, or when the capture met an obstacle', () => {
    expect(analyzeVisibleLabels(capture(null)).report.status).toBe('inconclusive');
    const blocked = { kind: 'challenge' as const, reason: 'a bot check' };
    expect(analyzeVisibleLabels(capture(DEFECTS, blocked)).report.status).toBe('inconclusive');
  });
});

describe('required fields', () => {
  it('fails a field its label marks required when its markup does not', () => {
    const marked = field({ selector: '#ok', markedRequired: true, required: true });
    const analysis = analyzeRequiredFields(capture([...DEFECTS, marked]));
    expect(analysis.report.status).toBe('failed');
    expect(titles(analysis)).toEqual(['The field "E-mail *" is marked required only by its look: #email']);
    expect(analysis.report.measurements?.map((m) => [m.name, m.value])).toEqual([
      ['fields marked required only by their look', 1],
      ['fields marked required', 2],
    ]);
  });

  it('passes a required field its label does not mark: the browser still says so', () => {
    expect(analyzeRequiredFields(capture([TEL])).report.status).toBe('passed');
  });
});

describe('input purpose', () => {
  it('asks the fields about the person for their autocomplete token, and for the type that shows the right keyboard', () => {
    const analysis = analyzeInputPurpose(capture(DEFECTS));
    expect(analysis.report.status).toBe('review');
    expect(analysis.findings.map((f) => [f.title, f.recommendation])).toEqual([
      [
        'The field "Seu nome" does not say it asks for a full name: form > input:nth-of-type(1)',
        'Add autocomplete="name", if the field asks for the person\'s own data.',
      ],
      [
        'The field "E-mail *" does not say it asks for an email address: #email',
        'Add autocomplete="email" and type="email", if the field asks for the person\'s own data.',
      ],
      [
        'The field "CEP" does not say it asks for a postal code: #cep',
        'Add autocomplete="postal-code", if the field asks for the person\'s own data.',
      ],
    ]);
    expect(analysis.report.measurements?.map((m) => [m.name, m.value])).toEqual([
      ['fields about the person that do not say so', 3],
      ['fields about the person', 4],
    ]);
  });

  it('takes "off" as a choice, "on" as saying nothing, and an email type as enough to know the purpose', () => {
    const code = field({ type: 'email', autocomplete: 'off' });
    const on = field({ selector: '#on', type: 'tel', autocomplete: 'on' });
    const analysis = analyzeInputPurpose(capture([code, on]));
    expect(titles(analysis)).toEqual(['The field "Field" does not say it asks for a phone number: #on']);
  });

  it('does not apply when no field asks for the person', () => {
    expect(analyzeInputPurpose(capture([MESSAGE])).report.status).toBe('not-applicable');
  });

  it('reads the purpose from the type first, then from the words', () => {
    expect(
      [
        field({ type: 'email', hint: 'phone' }),
        field({ hint: 'telefone celular' }),
        field({ hint: 'cep' }),
        field({ hint: 'sobrenome' }),
        field({ hint: 'first name' }),
        field({ hint: 'nome completo' }),
        field({ hint: 'endereço' }),
        field({ hint: 'nome do produto' }),
      ].map((f) => purposeOf(f)?.token),
    ).toEqual([
      'email',
      'tel',
      'postal-code',
      'family-name',
      'given-name',
      'name',
      'street-address',
      undefined,
    ]);
  });
});
