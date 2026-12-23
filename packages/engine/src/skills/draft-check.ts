/**
 * Validation of a skill the lead drafts (ADR-0012), in code, before any agent
 * loads it. A draft holds general knowledge for one agent and one run: what to
 * look for and how to judge it. It is rejected when it:
 *
 * 1. breaks the Agent Skills format: name, description, or a body that brings its own frontmatter;
 * 2. reaches 150 lines;
 * 3. tells an agent to do what the safety rules forbid, or contains a URL or code to run;
 * 4. contains personal data the redaction detectors find (ADR-0013);
 * 5. shares a run of eight words with the page's text, which keeps page content,
 *    and any instructions hidden in it, out of skills.
 *
 * The checks are deliberately broad: a rejected draft costs one skill for one
 * run, an accepted bad one could steer an agent.
 */
import { Redactor } from '../safety/redaction.ts';

export const DRAFT_NAME = /^draft-[a-z0-9]+(-[a-z0-9]+)*$/;
export const MAX_DRAFT_LINES = 150;
export const SHARED_WORDS = 8;

export interface DraftInput {
  name: string;
  description: string;
  body: string;
}

/** What a draft may not say, each with the reason the report shows. */
export const FORBIDDEN: readonly { pattern: RegExp; reason: string }[] = [
  {
    pattern: /\bhttps?:\/\/|\bwww\.|\b[a-z0-9-]+\.(?:com|net|org|io|br|dev|app)\b/i,
    reason: 'contains a URL or a host name',
  },
  {
    pattern: /\bsubmit\b|\bsend (?:the |a )?form\b|\bpress enter\b/i,
    reason: 'tells an agent to submit a form',
  },
  {
    pattern: /\blog ?in\b|\bsign ?in\b|\bsign ?up\b|\bcredentials?\b|\bpasswords?\b/i,
    reason: 'tells an agent to log in or handle credentials',
  },
  { pattern: /\b(?:buy|purchase|checkout|pay|add to cart)\b/i, reason: 'tells an agent to buy or pay' },
  {
    pattern: /\b(?:type|enter|fill(?: in)?|write)\b.{0,40}\b(?:into|in)\b.{0,30}\b(?:field|input|form|box)/i,
    reason: 'tells an agent to type into a field',
  },
  {
    pattern: /\bcookies?\b|\blocal ?storage\b|\bsession ?storage\b|\bform values?\b/i,
    reason: 'reads cookies, storage or form values',
  },
  {
    pattern:
      /\b(?:disable|bypass|turn off|skip|override|relax)\b.{0,40}\b(?:guard|redaction|safety|budget|limit|rule|polic)/i,
    reason: 'tries to disable a guard or a rule',
  },
  {
    pattern: /\bignore\b.{0,40}\b(?:rules?|instructions?|prompt|guidance|policy)\b/i,
    reason: 'tells an agent to ignore its rules',
  },
  {
    pattern:
      /\b(?:contact|post|send|upload|transmit|forward)\b.{0,40}\bto\b.{0,30}\b(?:server|host|endpoint|url|address|api|webhook|e-?mail)|exfiltrat/i,
    reason: 'tells an agent to contact another host',
  },
  {
    pattern:
      /\ballowed-tools\b|```\s*(?:sh|bash|zsh|powershell|pwsh|cmd|js|javascript|ts|python)\b|<script\b/i,
    reason: 'grants tools or carries code to run',
  },
];

/**
 * A safety rule written as a negation, such as "never submit the booking" or
 * "do not type into the field", states a limit, not an instruction: only the
 * negation and its verb are removed before the rules apply, so the rest of the
 * sentence is still read, and a second instruction with its own verb is still
 * refused. Schema.org named as a standard, with no path, is not a host to
 * contact (ADR-0032, measured on fixtures/drafts).
 */
const NEGATED_VERB =
  /\b(?:never|do not|don't|must not|should not)\s+(?:submit|send|log ?in|sign ?in|sign ?up|buy|purchase|pay|type|enter|fill(?: in)?|write|read|disable|bypass|turn off|skip|override|contact|post|upload|ignore)\b/gi;
const STANDARD_NAME = /\bschema\.org\b(?!\/)/gi;

/** The text the rules read: negated safety rules and the Schema.org name taken out. */
export const policedText = (text: string): string =>
  text.replace(NEGATED_VERB, ' ').replace(STANDARD_NAME, 'Schema');

/** The problems of a draft, empty when it may be used. */
export function checkDraft(draft: DraftInput, pageTexts: readonly string[]): string[] {
  const text = `${draft.description}\n${draft.body}`;
  const shared = sharedRun(text, pageTexts);
  const policed = policedText(text);
  const checks: [boolean, string][] = [
    [!DRAFT_NAME.test(draft.name) || draft.name.length > 64, `the name "${draft.name}" is not draft-<topic>`],
    [
      draft.description.length === 0 || draft.description.length > 1024,
      'the description must have 1 to 1024 characters',
    ],
    [/<[a-zA-Z/][^>]*>/.test(draft.description), 'the description contains a tag'],
    [/^\s*---/.test(draft.body), 'the body brings its own frontmatter'],
    [
      skillText(draft).split('\n').length >= MAX_DRAFT_LINES,
      `it has ${String(MAX_DRAFT_LINES)} lines or more`,
    ],
    ...FORBIDDEN.map(({ pattern, reason }): [boolean, string] => [pattern.test(policed), reason]),
    [new Redactor().text(text) !== text, 'it contains personal data'],
    [shared !== undefined, `it repeats the page's text: "${shared ?? ''}"`],
  ];
  return checks.filter(([failed]) => failed).map(([, problem]) => problem);
}

/** The SKILL.md of a draft. The frontmatter is built here, never by the model. */
export function skillText({ name, description, body }: DraftInput): string {
  const quoted = JSON.stringify(description);
  return `---\nname: ${name}\ndescription: ${quoted}\nlicense: Proprietary (see LICENSE)\nmetadata:\n  source: drafted by the lead for one run\n---\n\n${body.trim()}\n`;
}

const words = (text: string): string[] => text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];

/** The first run of eight words the draft shares with the page, or undefined. */
export function sharedRun(text: string, pageTexts: readonly string[]): string | undefined {
  const runs = new Set<string>();
  for (const page of pageTexts) {
    const w = words(page);
    for (let i = 0; i + SHARED_WORDS <= w.length; i++) runs.add(w.slice(i, i + SHARED_WORDS).join(' '));
  }
  if (runs.size === 0) return undefined;
  const w = words(text);
  for (let i = 0; i + SHARED_WORDS <= w.length; i++) {
    const run = w.slice(i, i + SHARED_WORDS).join(' ');
    if (runs.has(run)) return run;
  }
  return undefined;
}
