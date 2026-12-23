/**
 * Checks for the agent definitions, the skills and the Markdown links.
 * The functions are pure: they take file contents and return problems, so they
 * can be tested without touching the disk. validate.ts reads the files.
 */
import { parseDocument } from 'yaml';
import { conditionProblem } from '../../packages/engine/src/profile/conditions.ts';

export interface Problem {
  file: string;
  message: string;
  level: 'error' | 'warning';
}

const error = (file: string, message: string): Problem => ({ file, message, level: 'error' });
const warning = (file: string, message: string): Problem => ({ file, message, level: 'warning' });

/** Models an agent may use (ADR-0014). Update together with the price table when models change. */
export const KNOWN_MODELS = [
  'claude-opus-5-6',
  'claude-opus-5-5',
  'claude-sonnet-5-5',
  'claude-haiku-5-5',
] as const;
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
/** The project's own skills are the author's (ADR-0049); vendored ones keep theirs. */
const OWN_LICENSE = 'Proprietary (see LICENSE)';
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

type Check = readonly [failed: boolean, message: string];

/** The errors whose check failed, in the order given. */
const errorsWhere = (file: string, checks: readonly Check[]): Problem[] =>
  checks.filter(([failed]) => failed).map(([, message]) => error(file, message));

const KEBAB_CASE = /^[a-z0-9]+(-[a-z0-9]+)*$/;

/** Validates one skills/<dir>/SKILL.md against the Agent Skills specification and project rules. */
/**
 * A vendored skill (ADR-0006) is checked against the Agent Skills specification
 * only: its text is upstream's, unchanged, and skills/skills-lock.json pins it.
 */
export function checkVendoredSkill(dir: string, text: string): Problem[] {
  const file = `skills/${dir}/SKILL.md`;
  const parsed = parseFrontmatter(file, text);
  if ('problem' in parsed) return [parsed.problem];
  const { name, description } = parsed.data;
  return [
    ...skillName(file, name, dir),
    ...(typeof description === 'string' && description.length > 0 && description.length <= 1024
      ? []
      : [error(file, 'description must have 1 to 1024 characters')]),
  ];
}

export function checkSkill(dir: string, text: string): Problem[] {
  const file = `skills/${dir}/SKILL.md`;
  const parsed = parseFrontmatter(file, text);
  if ('problem' in parsed) return [parsed.problem];
  const { data, body } = parsed;
  const unknownKeys = Object.keys(data).filter((key) => !SKILL_KEYS.has(key));
  return [
    ...unknownKeys.map((key) => error(file, `unknown frontmatter key "${key}"`)),
    ...skillName(file, data.name, dir),
    ...skillDescription(file, data.description),
    ...skillFields(file, data),
    ...skillBody(file, body),
  ];
}

function skillName(file: string, name: unknown, dir: string): Problem[] {
  if (typeof name !== 'string' || !KEBAB_CASE.test(name) || name.length > 64) {
    return [error(file, `invalid name "${String(name)}"`)];
  }
  return errorsWhere(file, [
    [name !== dir, `name "${name}" does not match folder "${dir}"`],
    [/anthropic|claude/.test(name), 'name contains a reserved word'],
  ]);
}

function skillDescription(file: string, description: unknown): Problem[] {
  if (typeof description !== 'string' || description.length === 0 || description.length > 1024) {
    return [error(file, 'description must have 1 to 1024 characters')];
  }
  const errors = errorsWhere(file, [
    [/<[a-zA-Z/][^>]*>/.test(description), 'description contains a tag'],
    [/^(I|You|We)\b/.test(description), 'description is not in the third person'],
  ]);
  const saysWhen = /\bUse (only )?(when|on|for)\b/.test(description);
  return saysWhen ? errors : [...errors, warning(file, 'description does not say when to use the skill')];
}

function skillFields(file: string, { license, compatibility, metadata }: Data): Problem[] {
  return errorsWhere(file, [
    [license !== OWN_LICENSE, `license is "${String(license)}", expected ${OWN_LICENSE}`],
    [
      compatibility !== undefined && (typeof compatibility !== 'string' || compatibility.length > 500),
      'compatibility must be a string of at most 500 characters',
    ],
    ...metadataChecks(metadata),
  ]);
}

function metadataChecks(metadata: unknown): Check[] {
  if (metadata === undefined) return [];
  if (!isMap(metadata)) return [[true, 'metadata is not a map']];
  return Object.entries(metadata).map(([key, value]) => [
    typeof value !== 'string',
    `metadata.${key} is not a string`,
  ]);
}

function skillBody(file: string, body: string): Problem[] {
  const lines = body.split('\n').length;
  const approxTokens = Math.round(body.length / 4);
  return errorsWhere(file, [
    [lines >= 500, `body has ${lines} lines; the limit is 500`],
    [approxTokens >= 5000, `body has about ${approxTokens} tokens; the limit is 5000`],
    [!/^# /m.test(body), 'no H1 title'],
    [!/^## References$/m.test(body), 'no "## References" section'],
  ]);
}

/** Scenario IDs from the catalog table rows in docs/SCENARIOS.md, such as `visual.core`. */
export function scenarioIds(scenariosMarkdown: string): Set<string> {
  return new Set(
    [...scenariosMarkdown.matchAll(/^\| `([a-z0-9]+\.[a-z0-9-]+)` \|/gm)].map((m) => m[1] ?? ''),
  );
}

const isModel = (model: unknown): boolean => (KNOWN_MODELS as readonly unknown[]).includes(model);
const isEffort = (effort: unknown): boolean => EFFORTS.includes(String(effort));
const isPositiveInteger = (value: unknown): boolean => Number.isInteger(value) && Number(value) > 0;
const isEscalation = (value: unknown): boolean =>
  isMap(value) && isModel(value.model) && isEffort(value.effort);

/** The `claude` block of an agent: model, effort, limits and, for specialists, escalation (ADR-0014). */
function checkClaude(file: string, role: unknown, claude: unknown): Problem[] {
  const c = isMap(claude) ? claude : {};
  const maxOutput = c['max-output-tokens'];
  const budget = c['token-budget'];
  return [
    ...errorsWhere(file, [
      [!isModel(c.model), `claude.model "${String(c.model)}" is not a known model`],
      [!isEffort(c.effort), `claude.effort "${String(c.effort)}" is invalid`],
      [c.thinking !== 'adaptive', 'claude.thinking must be adaptive'],
    ]),
    ...effortByTask(file, c['effort-by-task']),
    ...errorsWhere(file, [
      [!isPositiveInteger(maxOutput), 'claude.max-output-tokens must be a positive integer'],
      [!isPositiveInteger(budget), 'claude.token-budget must be a positive integer'],
      [Number(maxOutput) > Number(budget), 'claude.max-output-tokens exceeds claude.token-budget'],
      [
        role === 'specialist' && !isEscalation(c.escalation),
        'a specialist needs a valid claude.escalation model and effort',
      ],
    ]),
  ];
}

function effortByTask(file: string, byTask: unknown): Problem[] {
  if (byTask === undefined) return [];
  const entries = isMap(byTask) ? Object.entries(byTask) : [];
  return errorsWhere(file, [
    [entries.length === 0, 'claude.effort-by-task must map tasks to efforts'],
    ...entries.map(([task, effort]): Check => [
      !isEffort(effort),
      `claude.effort-by-task.${task} "${String(effort)}" is invalid`,
    ]),
  ]);
}

export interface AgentFile {
  fileName: string;
  text: string;
}

/** What one agent definition declares, and the problems found in it. */
interface AgentCheck {
  id: string;
  skills: string[];
  scenarios: string[];
  problems: Problem[];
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
  vendored: readonly string[] = [],
): Problem[] {
  const known = new Set<string>([...skillNames, ...vendored]);
  const problems: Problem[] = [];
  const agents: AgentCheck[] = [];
  for (const { fileName, text } of agentFiles) {
    const file = `agents/${fileName}`;
    const parsed = parseFrontmatter(file, text);
    if ('problem' in parsed) problems.push(parsed.problem);
    else if (fileName === 'shared.md') {
      problems.push(
        ...errorsWhere(file, [
          [parsed.data.kind !== 'shared-instructions', 'kind must be shared-instructions'],
        ]),
      );
    } else {
      const agent = checkAgent(file, fileName, parsed.data, { knownSkills: known, catalog: scenarios });
      problems.push(...agent.problems);
      agents.push(agent);
    }
  }
  return [...problems, ...catalogCoverage(agents, scenarios, skillNames)];
}

/** What every agent is checked against: the skills that exist and the scenario catalog. */
interface Known {
  knownSkills: Set<string>;
  catalog: Set<string>;
}

function checkAgent(file: string, fileName: string, d: Data, { knownSkills, catalog }: Known): AgentCheck {
  const id = String(d.id);
  const skills = agentSkills(file, d.skills, knownSkills);
  const scenarios = strings(d.scenarios);
  const problems = [
    ...AGENT_KEYS.filter((key) => !(key in d)).map((key) => error(file, `missing key "${key}"`)),
    ...errorsWhere(file, [
      [id !== fileName.replace(/\.md$/, ''), `id "${id}" does not match the file name`],
      [!CONTEXTS.includes(String(d.context)), `invalid context "${String(d.context)}"`],
    ]),
    ...checkClaude(file, d.role, d.claude),
    ...errorsWhere(
      file,
      strings(d['safety-classes']).map((c): Check => [
        !SAFETY_CLASSES.includes(c),
        `invalid safety class "${c}"`,
      ]),
    ),
    ...skills.problems,
    ...errorsWhere(
      file,
      scenarios.flatMap((s): Check[] => [
        [!catalog.has(s), `unknown scenario "${s}"`],
        [!s.startsWith(`${id}.`), `scenario "${s}" belongs to another agent`],
      ]),
    ),
  ];
  return { id, skills: skills.names, scenarios, problems };
}

/**
 * The skills an agent loads, always and under conditions, and the problems in
 * that list. A skill may sit under several conditions, and loads once when any
 * of them is met.
 */
function agentSkills(
  file: string,
  value: unknown,
  known: Set<string>,
): { names: string[]; problems: Problem[] } {
  const skills = isMap(value) ? value : {};
  const always = strings(skills.always);
  const when = Object.entries(isMap(skills.when) ? skills.when : {});
  const conditional = new Set(when.flatMap(([, list]) => strings(list)));
  const names = [...new Set([...always, ...conditional])];
  const problems = errorsWhere(file, [
    [!always.includes('privacy-guard'), 'privacy-guard is not always loaded'],
    [new Set(always).size !== always.length, 'a skill is listed twice in always'],
    ...when.flatMap(([condition, list]): Check[] => {
      const problem = conditionProblem(condition);
      const listed = strings(list);
      return [
        [problem !== undefined, `skill condition "${condition}": ${problem ?? ''}`],
        [!Array.isArray(list), `skill condition "${condition}" is not a list`],
        [new Set(listed).size !== listed.length, `skill condition "${condition}" lists a skill twice`],
      ];
    }),
    ...always
      .filter((skill) => conditional.has(skill))
      .map((skill): Check => [true, `skill "${skill}" is always loaded and also under a condition`]),
    ...names.map((skill): Check => [!known.has(skill), `unknown skill "${skill}"`]),
  ]);
  return { names, problems };
}

/** Every catalog scenario is listed by its agent, and every project skill is used by some agent. */
function catalogCoverage(agents: AgentCheck[], catalog: Set<string>, skillNames: string[]): Problem[] {
  const used = new Set(agents.flatMap((a) => a.skills));
  const unlisted = agents
    .filter((a) => SPECIALISTS.includes(a.id))
    .flatMap((a) =>
      [...catalog]
        .filter((s) => s.startsWith(`${a.id}.`) && !a.scenarios.includes(s))
        .map((s) => error(`agents/${a.id}.md`, `catalog scenario "${s}" is not listed`)),
    );
  const unused = skillNames
    .filter((skill) => !used.has(skill))
    .map((skill) => error(`skills/${skill}`, 'not used by any agent'));
  return [...unlisted, ...unused];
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
