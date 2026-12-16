/**
 * The dom agent's form checks (docs/CHECKS.md, DOM; forms-audit): they read
 * the fields of capture A by their markup, never typing or submitting, and the
 * agent confirms what they find on capture B, the reload. A field with no
 * name at all is dom.accessible-names' defect, never reported again here.
 */
import { requireCheck, type CheckDefinition } from '../checks/catalog.ts';
import type { CaptureData } from '../schemas/capture.ts';
import type { Analysis } from './confirm.ts';
import { conclude, inconclusive, notApplicable, obstructed, type Problem } from './conclude.ts';

const checks = {
  labels: requireCheck('dom.visible-labels'),
  required: requireCheck('dom.required-fields'),
  purpose: requireCheck('dom.input-purpose'),
};

type Forms = NonNullable<CaptureData['forms']>;
type Field = Forms['fields'][number];

/** The capture's fields, or the result when the check cannot be judged without them. */
function fieldsOf(check: CheckDefinition, capture: CaptureData): Forms | Analysis {
  const blocked = obstructed(check, capture);
  if (blocked) return blocked;
  const forms = capture.forms;
  if (!forms) return inconclusive(check, capture, `capture ${capture.id} could not read the form fields`);
  if (forms.total === 0) return notApplicable(check, capture, 'the page shows no form field');
  return forms;
}

const isAnalysis = (value: Forms | Analysis): value is Analysis => 'report' in value;

const named = (field: Field) => (field.name ? `"${field.name}"` : 'without a name');
const at = (field: Field) => [{ kind: 'selector' as const, selector: field.selector }];

/** Fields named only by a placeholder or a title: a field with no name is dom.accessible-names'. */
export function unlabeled(forms: Forms): Field[] {
  return forms.fields.filter((f) => f.nameFrom === 'placeholder' || f.nameFrom === 'title');
}

export function analyzeVisibleLabels(capture: CaptureData): Analysis {
  const check = checks.labels;
  const forms = fieldsOf(check, capture);
  if (isAnalysis(forms)) return forms;
  const weak = unlabeled(forms);
  const problems = weak.map((field): Problem => {
    const by = field.nameFrom === 'placeholder' ? 'a placeholder' : 'a tooltip';
    return {
      title: `The field ${named(field)} has only ${by} for a label: ${field.selector}`,
      description:
        field.nameFrom === 'placeholder'
          ? 'The placeholder disappears as soon as the person types, so they lose what the field asks for, and its light text is often hard to read.'
          : 'The title shows only on hover, never on a touch screen or to someone using the keyboard.',
      recommendation: `Add a visible <label for> that says what the field asks for; a test then finds it with page.getByLabel('${field.name.replace(/'/g, "\\'")}').`,
      evidence: at(field),
    };
  });
  return conclude(check, capture, {
    problems,
    measurements: [
      { name: 'fields labeled only by a placeholder or a title', value: weak.length, unit: 'count' },
      { name: 'form fields', value: forms.total, unit: 'count' },
    ],
  });
}

export function analyzeRequiredFields(capture: CaptureData): Analysis {
  const check = checks.required;
  const forms = fieldsOf(check, capture);
  if (isAnalysis(forms)) return forms;
  const marked = forms.fields.filter((f) => f.markedRequired);
  const problems = marked
    .filter((f) => !f.required)
    .map((field): Problem => ({
      title: `The field ${named(field)} is marked required only by its look: ${field.selector}`,
      description:
        'Its label shows it is required, but its markup does not: screen readers do not say so, and the browser cannot warn before the form is sent.',
      recommendation:
        'Add the required attribute, or aria-required="true" when the form validates by script, and say once at the top of the form what the asterisk means.',
      evidence: at(field),
    }));
  return conclude(check, capture, {
    problems,
    measurements: [
      { name: 'fields marked required only by their look', value: problems.length, unit: 'count' },
      { name: 'fields marked required', value: marked.length, unit: 'count' },
    ],
  });
}

/** What a field asks for, by its type or the words in its name, id and label, with its autocomplete token. */
const PURPOSES: readonly { token: string; what: string; type?: string; words: RegExp }[] = [
  { token: 'email', what: 'an email address', type: 'email', words: /\be-?mail\b/ },
  {
    token: 'tel',
    what: 'a phone number',
    type: 'tel',
    words: /\b(phone|telephone|telefone|tel|celular|mobile|whatsapp)\b/,
  },
  { token: 'postal-code', what: 'a postal code', words: /\b(cep|zip|postal|postcode)\b/ },
  { token: 'family-name', what: 'a last name', words: /\b(last.?name|surname|sobrenome)\b/ },
  { token: 'given-name', what: 'a first name', words: /\b(first.?name|given.?name|primeiro.?nome)\b/ },
  { token: 'name', what: 'a full name', words: /\b(full.?name|your.?name|nome.?completo|seu.?nome)\b/ },
  { token: 'street-address', what: 'an address', words: /\b(address|endere[cç]o)\b/ },
];

/** The purpose a field shows, by its type first, then by its words. */
export function purposeOf(field: Field): (typeof PURPOSES)[number] | undefined {
  return PURPOSES.find((p) => p.type === field.type) ?? PURPOSES.find((p) => p.words.test(field.hint));
}

/** What a field lacks to say its purpose: an autocomplete token, and the type that shows the right keyboard. */
function lacks(field: Field, purpose: (typeof PURPOSES)[number]): string[] {
  const missing: string[] = [];
  // "off" is a deliberate choice, such as a one-time code: only an absent token or "on" says nothing.
  const token = field.autocomplete?.toLowerCase();
  if (token === undefined || token === 'on') missing.push(`autocomplete="${purpose.token}"`);
  if (purpose.type && field.type === 'text') missing.push(`type="${purpose.type}"`);
  return missing;
}

export function analyzeInputPurpose(capture: CaptureData): Analysis {
  const check = checks.purpose;
  const forms = fieldsOf(check, capture);
  if (isAnalysis(forms)) return forms;
  let personal = 0;
  const problems = forms.fields.flatMap((field): Problem[] => {
    const purpose = purposeOf(field);
    if (!purpose) return [];
    personal++;
    const missing = lacks(field, purpose);
    if (missing.length === 0) return [];
    return [
      {
        title: `The field ${named(field)} does not say it asks for ${purpose.what}: ${field.selector}`,
        description:
          'Without it, browsers and password managers cannot fill the field, and phones show the general keyboard: people with motor or memory difficulties type it all by hand.',
        recommendation: `Add ${missing.join(' and ')}, if the field asks for the person's own data.`,
        evidence: at(field),
      },
    ];
  });
  if (personal === 0)
    return notApplicable(check, capture, 'no field asks for an email, a phone, a name or an address');
  return conclude(check, capture, {
    problems,
    measurements: [
      { name: 'fields about the person that do not say so', value: problems.length, unit: 'count' },
      { name: 'fields about the person', value: personal, unit: 'count' },
    ],
  });
}
