import { describe, expect, it } from 'vitest';
import { anchors, checkAgents, checkSkill, linkTargets, scenarioIds, slug } from './checks.ts';

const skill = (fields: string, body = '# Title\n\nText.\n\n## References\n\n- x\n') =>
  `---\n${fields}\n---\n${body}`;
const goodSkill = skill(
  'name: privacy-guard\ndescription: Redacts personal data. Use when handling page evidence.\nlicense: Proprietary (see LICENSE)\nmetadata:\n  version: "1.0"',
);

const agent = (overrides: Record<string, string> = {}) => {
  const fields: Record<string, string> = {
    id: 'visual',
    name: 'Visual agent',
    role: 'specialist',
    area: 'visual',
    version: '2',
    claude:
      '\n  model: claude-haiku-5-5\n  effort: low\n  thinking: adaptive\n  max-output-tokens: 2000\n  token-budget: 15000\n  escalation: { model: claude-sonnet-5-5, effort: medium }',
    context: 'own',
    'safety-classes': '[passive]',
    scenarios: '[visual.core]',
    skills: '\n  always: [privacy-guard]',
    budget: '{}',
    outputs: '[agent-result@1]',
    ...overrides,
  };
  const yaml = Object.entries(fields)
    .map(([k, v]) => `${k}: ${v}`)
    .join('\n');
  return { fileName: 'visual.md', text: `---\n${yaml}\n---\nPrompt.\n` };
};
const catalog = new Set(['visual.core']);
const messages = (problems: { message: string }[]) => problems.map((p) => p.message);

describe('checkSkill', () => {
  it('accepts a valid skill', () => {
    expect(checkSkill('privacy-guard', goodSkill)).toEqual([]);
  });

  it('rejects a name that does not match its folder', () => {
    expect(messages(checkSkill('other', goodSkill))).toContain(
      'name "privacy-guard" does not match folder "other"',
    );
  });

  it('rejects unknown keys, a wrong license and a missing References section', () => {
    const text = skill('name: x\ndescription: Does x. Use when y.\nlicense: MIT\nowner: me', '# T\n');
    expect(messages(checkSkill('x', text))).toEqual([
      'unknown frontmatter key "owner"',
      'license is "MIT", expected Proprietary (see LICENSE)',
      'no "## References" section',
    ]);
  });

  it('rejects CR line endings and duplicate YAML keys', () => {
    expect(messages(checkSkill('x', goodSkill.replaceAll('\n', '\r\n')))[0]).toMatch(/CR characters/);
    expect(messages(checkSkill('x', skill('name: x\nname: y')))[0]).toMatch(/YAML error/);
  });

  it('warns when the description does not say when to use the skill', () => {
    const text = skill('name: x\ndescription: Does x.\nlicense: Proprietary (see LICENSE)');
    expect(checkSkill('x', text)).toEqual([
      {
        file: 'skills/x/SKILL.md',
        message: 'description does not say when to use the skill',
        level: 'warning',
      },
    ]);
  });
});

describe('checkAgents', () => {
  it('accepts a valid agent', () => {
    expect(checkAgents([agent()], ['privacy-guard'], catalog)).toEqual([]);
  });

  it('rejects an unknown model and a missing escalation', () => {
    const claude =
      '\n  model: claude-haiku-9\n  effort: low\n  thinking: adaptive\n  max-output-tokens: 2000\n  token-budget: 15000';
    expect(messages(checkAgents([agent({ claude })], ['privacy-guard'], catalog))).toEqual([
      'claude.model "claude-haiku-9" is not a known model',
      'a specialist needs a valid claude.escalation model and effort',
    ]);
  });

  it('checks the effort of every task', () => {
    const claude = (byTask: string) =>
      `\n  model: claude-haiku-5-5\n  effort: low\n  effort-by-task: ${byTask}\n  thinking: adaptive\n  max-output-tokens: 2000\n  token-budget: 15000\n  escalation: { model: claude-sonnet-5-5, effort: medium }`;
    const check = (byTask: string) =>
      messages(checkAgents([agent({ claude: claude(byTask) })], ['privacy-guard'], catalog));
    expect(check('{ plan: high, directive: low }')).toEqual([]);
    expect(check('{ plan: huge }')).toEqual(['claude.effort-by-task.plan "huge" is invalid']);
    expect(check('[high]')).toEqual(['claude.effort-by-task must map tasks to efforts']);
  });

  it('rejects an output limit above the budget', () => {
    const claude =
      '\n  model: claude-haiku-5-5\n  effort: low\n  thinking: adaptive\n  max-output-tokens: 20000\n  token-budget: 15000\n  escalation: { model: claude-sonnet-5-5, effort: medium }';
    expect(messages(checkAgents([agent({ claude })], ['privacy-guard'], catalog))).toEqual([
      'claude.max-output-tokens exceeds claude.token-budget',
    ]);
  });

  it('accepts conditions a profile can meet and refuses the others', () => {
    const when = (conditions: string) =>
      agent({ skills: `\n  always: [privacy-guard]\n  when:${conditions}` });
    const valid = '\n    page-type:store: [x]\n    language:not-en: [y]\n    tech:nextjs: [z]';
    expect(checkAgents([when(valid)], ['privacy-guard', 'x', 'y', 'z'], catalog)).toEqual([]);
    expect(
      messages(checkAgents([when('\n    page-type:product: [x]')], ['privacy-guard', 'x'], catalog)),
    ).toEqual([
      'skill condition "page-type:product": page-type "product" is not one of store, article, app, docs, landing, form, error, unknown',
    ]);
  });

  it('lets a skill load under several conditions, never twice in one list', () => {
    const skills = (lists: string) => agent({ skills: `\n  always: [privacy-guard]${lists}` });
    const known = ['privacy-guard', 'x'];
    const either = '\n  when:\n    tech:react: [x]\n    tech:vue: [x]';
    expect(checkAgents([skills(either)], known, catalog)).toEqual([]);
    const twice = '\n  when:\n    tech:react: [x, x]\n    feature:forms: [privacy-guard]';
    expect(messages(checkAgents([skills(twice)], known, catalog))).toEqual([
      'skill condition "tech:react" lists a skill twice',
      'skill "privacy-guard" is always loaded and also under a condition',
    ]);
    const always = agent({ skills: '\n  always: [privacy-guard, x, x]' });
    expect(messages(checkAgents([always], known, catalog))).toEqual(['a skill is listed twice in always']);
  });

  it('requires privacy-guard and known skills and scenarios', () => {
    const a = agent({ skills: '\n  always: [made-up]', scenarios: '[visual.nope]' });
    expect(messages(checkAgents([a], ['privacy-guard'], catalog))).toEqual([
      'privacy-guard is not always loaded',
      'unknown skill "made-up"',
      'unknown scenario "visual.nope"',
      'catalog scenario "visual.core" is not listed',
      'not used by any agent',
    ]);
  });
});

describe('Markdown helpers', () => {
  it('builds GitHub anchors, numbering repeated headings', () => {
    expect([
      ...anchors('# How it works\n## Step 1: plan\n## Step 1: plan\n```\n# not a heading\n```\n'),
    ]).toEqual(['how-it-works', 'step-1-plan', 'step-1-plan-1']);
    expect(slug('`agents/` and **skills**')).toBe('agents-and-skills');
  });

  it('finds link targets outside code', () => {
    expect(linkTargets('See [a](docs/A.md#x) and `[b](c.md)`.\n```\n[d](e.md)\n```')).toEqual([
      'docs/A.md#x',
    ]);
  });

  it('reads scenario IDs from catalog table rows', () => {
    expect([...scenarioIds('| `visual.core` | Always |\n| other |\n| `dom.search-a11y` | x |')]).toEqual([
      'visual.core',
      'dom.search-a11y',
    ]);
  });
});
