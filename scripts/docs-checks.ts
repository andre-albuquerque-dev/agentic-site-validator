/**
 * Checks for the agent definitions, the skills and the Markdown links.
 * The functions are pure: they take file contents and return problems, so they
 * can be tested without touching the disk. validate-docs.ts reads the files.
 */
import { parseDocument } from 'yaml';

export interface Problem {
  file: string;
  message: string;
  level: 'error' | 'warning';
}

const error = (file: string, message: string): Problem => ({ file, message, level: 'error' });
const warning = (file: string, message: string): Problem => ({ file, message, level: 'warning' });

/** Skills referenced by agents that are vendored in stage 9 (docs/SKILLS.md), not yet in skills/. */
export const VENDORED_SKILLS = [
  'accessibility',
  'performance',
  'core-web-vitals',
  'best-practices',
  'seo',
  'web-quality-audit',
] as const;

/** Models an agent may use (ADR-0014). Update together with the price table when models change. */
export const KNOWN_MODELS = ['claude-opus-5-5', 'claude-sonnet-5-5', 'claude-haiku-5-5'] as const;
const EFFORTS = ['low', 'medium', 'high', 'xhigh', 'max'];
const SAFETY_CLASSES = ['passive', 'interactive', 'search', 'load'];
const CONTEXTS = ['own', 'shared-desktop', 'none'];
const SPECIALISTS = ['visual', 'responsive', 'dom', 'console', 'network', 'performance'];
const AGENT_KEYS = [
  'id',
  'name',
  'role',
  'area',
  'version',
  'claude',
  'context',
  'safety-classes',
  'skills',
  'budget',
  'outputs',
];
const SKILL_KEYS = new Set(['name', 'description', 'license', 'compatibility', 'metadata', 'allowed-tools']);

type Data = Record<string, unknown>;
const isMap = (v: unknown): v is Data => typeof v === 'object' && v !== null && !Array.isArray(v);
const strings = (v: unknown): string[] =>
  Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];

export function parseFrontmatter(
  file: string,
  text: string,
): { data: Data; body: string } | { problem: Problem } {
  if (text.includes('\r')) return { problem: error(file, 'contains CR characters; use LF line endings') };
  if (!text.startsWith('---\n')) return { problem: error(file, 'does not start with a frontmatter block') };
  const end = text.indexOf('\n---\n', 4);
  if (end < 0) return { problem: error(file, 'frontmatter block is not closed') };
  const doc = parseDocument(text.slice(4, end), { uniqueKeys: true, strict: true });
  if (doc.errors.length > 0) {
    return { problem: error(file, `YAML error: ${doc.errors.map((e) => e.message).join('; ')}`) };
  }
  const data: unknown = doc.toJS();
  if (!isMap(data)) return { problem: error(file, 'frontmatter is not a map') };
  return { data, body: text.slice(end + 5) };
}

/** Validates one skills/<dir>/SKILL.md against the Agent Skills specification and project rules. */
export function checkSkill(dir: string, text: string): Problem[] {
  const file = `skills/${dir}/SKILL.md`;
  const parsed = parseFrontmatter(file, text);
  if ('problem' in parsed) return [parsed.problem];
  const { data, body } = parsed;
  const problems: Problem[] = [];

  for (const key of Object.keys(data)) {
    if (!SKILL_KEYS.has(key)) problems.push(error(file, `unknown frontmatter key "${key}"`));
  }
  const { name, description, license, compatibility, metadata } = data;
  if (typeof name !== 'string' || !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(name) || name.length > 64) {
    problems.push(error(file, `invalid name "${String(name)}"`));
  } else {
    if (name !== dir) problems.push(error(file, `name "${name}" does not match folder "${dir}"`));
    if (/anthropic|claude/.test(name)) problems.push(error(file, 'name contains a reserved word'));
  }
  if (typeof description !== 'string' || description.length === 0 || description.length > 1024) {
    problems.push(error(file, 'description must have 1 to 1024 characters'));
  } else {
    if (/<[a-zA-Z/][^>]*>/.test(description)) problems.push(error(file, 'description contains a tag'));
    if (/^(I|You|We)\b/.test(description))
      problems.push(error(file, 'description is not in the third person'));
    if (!/\bUse (only )?(when|on|for)\b/.test(description)) {
      problems.push(warning(file, 'description does not say when to use the skill'));
    }
  }
  if (license !== 'Apache-2.0')
    problems.push(error(file, `license is "${String(license)}", expected Apache-2.0`));
  if (compatibility !== undefined && (typeof compatibility !== 'string' || compatibility.length > 500)) {
    problems.push(error(file, 'compatibility must be a string of at most 500 characters'));
  }
  if (metadata !== undefined) {
    if (!isMap(metadata)) problems.push(error(file, 'metadata is not a map'));
    else {
      for (const [key, value] of Object.entries(metadata)) {
        if (typeof value !== 'string') problems.push(error(file, `metadata.${key} is not a string`));
      }
    }
  }
  const lines = body.split('\n').length;
  if (lines >= 500) problems.push(error(file, `body has ${lines} lines; the limit is 500`));
  const approxTokens = Math.round(body.length / 4);
  if (approxTokens >= 5000)
    problems.push(error(file, `body has about ${approxTokens} tokens; the limit is 5000`));
  if (!/^# /m.test(body)) problems.push(error(file, 'no H1 title'));
  if (!/^## References$/m.test(body)) problems.push(error(file, 'no "## References" section'));
  return problems;
}

/** Scenario IDs from the catalog table rows in docs/SCENARIOS.md, such as `visual.core`. */
export function scenarioIds(scenariosMarkdown: string): Set<string> {
  return new Set(
    [...scenariosMarkdown.matchAll(/^\| `([a-z0-9]+\.[a-z0-9-]+)` \|/gm)].map((m) => m[1] ?? ''),
  );
}

function checkClaude(file: string, role: unknown, claude: unknown): Problem[] {
  const problems: Problem[] = [];
  const c = isMap(claude) ? claude : {};
  const models: readonly unknown[] = KNOWN_MODELS;
  if (!models.includes(c.model))
    problems.push(error(file, `claude.model "${String(c.model)}" is not a known model`));
  if (!EFFORTS.includes(String(c.effort)))
    problems.push(error(file, `claude.effort "${String(c.effort)}" is invalid`));
  if (c.thinking !== 'adaptive') problems.push(error(file, 'claude.thinking must be adaptive'));
  const byTask = c['effort-by-task'];
  if (byTask !== undefined) {
    const entries = isMap(byTask) ? Object.entries(byTask) : [];
    if (entries.length === 0) problems.push(error(file, 'claude.effort-by-task must map tasks to efforts'));
    for (const [task, effort] of entries) {
      if (!EFFORTS.includes(String(effort)))
        problems.push(error(file, `claude.effort-by-task.${task} "${String(effort)}" is invalid`));
    }
  }
  const maxOutput = c['max-output-tokens'];
  const budget = c['token-budget'];
  for (const [key, value] of [
    ['max-output-tokens', maxOutput],
    ['token-budget', budget],
  ] as const) {
    if (!(Number.isInteger(value) && Number(value) > 0))
      problems.push(error(file, `claude.${key} must be a positive integer`));
  }
  if (Number(maxOutput) > Number(budget))
    problems.push(error(file, 'claude.max-output-tokens exceeds claude.token-budget'));
  if (role === 'specialist') {
    const esc = c.escalation;
    if (!isMap(esc) || !models.includes(esc.model) || !EFFORTS.includes(String(esc.effort))) {
      problems.push(error(file, 'a specialist needs a valid claude.escalation model and effort'));
    }
  }
  return problems;
}

export interface AgentFile {
  fileName: string;
  text: string;
}

/**
 * Validates agents/*.md: required keys, model settings, safety classes, that every
 * skill and scenario exists, that privacy-guard is always loaded, and that every
 * catalog scenario and every project skill is used.
 */
export function checkAgents(
  agentFiles: AgentFile[],
  skillNames: string[],
  scenarios: Set<string>,
): Problem[] {
  const problems: Problem[] = [];
  const used = new Set<string>();
  const known = new Set<string>([...skillNames, ...VENDORED_SKILLS]);
  const listedScenarios = new Map<string, string[]>();

  for (const { fileName, text } of agentFiles) {
    const file = `agents/${fileName}`;
    const parsed = parseFrontmatter(file, text);
    if ('problem' in parsed) {
      problems.push(parsed.problem);
      continue;
    }
    const d = parsed.data;
    if (fileName === 'shared.md') {
      if (d.kind !== 'shared-instructions') problems.push(error(file, 'kind must be shared-instructions'));
      continue;
    }
    for (const key of AGENT_KEYS) if (!(key in d)) problems.push(error(file, `missing key "${key}"`));
    const id = String(d.id);
    if (id !== fileName.replace(/\.md$/, ''))
      problems.push(error(file, `id "${id}" does not match the file name`));
    if (!CONTEXTS.includes(String(d.context)))
      problems.push(error(file, `invalid context "${String(d.context)}"`));
    problems.push(...checkClaude(file, d.role, d.claude));
    for (const c of strings(d['safety-classes'])) {
      if (!SAFETY_CLASSES.includes(c)) problems.push(error(file, `invalid safety class "${c}"`));
    }

    const skills = isMap(d.skills) ? d.skills : {};
    const always = strings(skills.always);
    if (!always.includes('privacy-guard')) problems.push(error(file, 'privacy-guard is not always loaded'));
    const all = [...always];
    const when = isMap(skills.when) ? skills.when : {};
    for (const [condition, list] of Object.entries(when)) {
      if (!/^(feature|page-type|language|target|rendering|framework):[a-z0-9-]+$/.test(condition)) {
        problems.push(error(file, `invalid skill condition "${condition}"`));
      }
      if (!Array.isArray(list)) problems.push(error(file, `skill condition "${condition}" is not a list`));
      all.push(...strings(list));
    }
    for (const skill of all) {
      if (!known.has(skill)) problems.push(error(file, `unknown skill "${skill}"`));
      used.add(skill);
    }
    if (new Set(all).size !== all.length) problems.push(error(file, 'a skill is listed twice'));

    const own = strings(d.scenarios);
    listedScenarios.set(id, own);
    for (const s of own) {
      if (!scenarios.has(s)) problems.push(error(file, `unknown scenario "${s}"`));
      if (!s.startsWith(`${id}.`)) problems.push(error(file, `scenario "${s}" belongs to another agent`));
    }
  }

  for (const id of SPECIALISTS) {
    const listed = listedScenarios.get(id);
    if (!listed) continue;
    for (const s of scenarios) {
      if (s.startsWith(`${id}.`) && !listed.includes(s)) {
        problems.push(error(`agents/${id}.md`, `catalog scenario "${s}" is not listed`));
      }
    }
  }
  for (const skill of skillNames) {
    if (!used.has(skill)) problems.push(error(`skills/${skill}`, 'not used by any agent'));
  }
  return problems;
}

/** GitHub's heading anchor: lower case, punctuation removed, spaces to hyphens. */
export function slug(heading: string): string {
  return heading
    .trim()
    .toLowerCase()
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/[`*~]/g, '')
    .replace(/[^\p{L}\p{N}\p{M}_\- ]/gu, '')
    .replace(/ /g, '-');
}

const blankCodeBlocks = (text: string): string =>
  text.replace(/```[\s\S]*?```/g, (block) => block.replace(/[^\n]/g, ' '));

/** Every anchor a Markdown file defines, with GitHub's -1, -2 suffixes for repeated headings. */
export function anchors(markdown: string): Set<string> {
  const seen = new Map<string, number>();
  const result = new Set<string>();
  for (const line of blankCodeBlocks(markdown).split('\n')) {
    const match = /^#{1,6}\s+(.*?)\s*#*\s*$/.exec(line);
    if (!match) continue;
    const base = slug(match[1] ?? '');
    const count = seen.get(base) ?? 0;
    seen.set(base, count + 1);
    result.add(count > 0 ? `${base}-${count}` : base);
  }
  return result;
}

/** Link targets in a Markdown file, ignoring code blocks and inline code. */
export function linkTargets(markdown: string): string[] {
  const text = blankCodeBlocks(markdown).replace(/`[^`\n]*`/g, '');
  return [...text.matchAll(/\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g)].map((m) => m[1] ?? '');
}
