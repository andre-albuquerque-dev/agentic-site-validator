import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, describe, expect, it } from 'vitest';
import { TokenAccount } from './account.ts';
import { costOf, PRICES } from './pricing.ts';
import { effortFor, loadRoles, roleOf } from './roles.ts';
import { SkillLibrary } from './skills.ts';

const repo = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..');

describe('roles from the agent definitions', () => {
  const roles = loadRoles(join(repo, 'agents'));

  it('reads the model, effort and budgets of ADR-0014 for every agent', () => {
    expect([...roles.keys()].sort()).toEqual([
      'console',
      'designer',
      'dom',
      'judge',
      'lead',
      'network',
      'performance',
      'responsive',
      'visual',
    ]);
    expect(roles.get('lead')).toMatchObject({
      model: 'claude-opus-5-5',
      maxOutputTokens: 12_000,
      tokenBudget: 90_000,
    });
    expect(roles.get('judge')).toMatchObject({ model: 'claude-sonnet-5-5', effort: 'medium' });
    expect(roles.get('judge')).not.toHaveProperty('escalation');
    // The one that looks at images, only when the user asks (ADR-0043).
    expect(roles.get('designer')).toMatchObject({ model: 'claude-opus-5-6', effort: 'medium' });
    expect(roles.get('dom')).toMatchObject({
      model: 'claude-haiku-5-5',
      effort: 'low',
      escalation: { model: 'claude-sonnet-5-5', effort: 'medium' },
    });
  });

  it('picks the effort per lead task, and the default otherwise', () => {
    const lead = roles.get('lead');
    if (!lead) throw new Error('no lead');
    expect([
      effortFor(lead, 'plan'),
      effortFor(lead, 'directive'),
      effortFor(lead),
      effortFor(lead, 'other'),
    ]).toEqual(['high', 'low', 'high', 'high']);
  });

  it('refuses an unknown model and a file without frontmatter', () => {
    const text = (model: string) =>
      `---\nid: x\nclaude:\n  model: ${model}\n  effort: low\n  thinking: adaptive\n  max-output-tokens: 1\n  token-budget: 2\n---\n`;
    expect(roleOf(text('claude-haiku-5-5'))).toMatchObject({ agentId: 'x', tokenBudget: 2 });
    expect(() => roleOf(text('gpt-5'))).toThrow();
    expect(() => roleOf('no frontmatter')).toThrow('no frontmatter');
    expect(roleOf('---\nid: x\n---\n')).toBeUndefined();
  });
});

describe('prices and the token account', () => {
  it('prices a reply at the model that answered, cache writes at 1.25 times input', () => {
    const use = { inputTokens: 1_000_000, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 1_000_000 };
    expect(costOf('claude-opus-5-5', use)).toBeCloseTo(4 + 5);
    expect(PRICES['claude-haiku-5-5']).toEqual({ input: 0.1, output: 0.5, cacheRead: 0.01 });
  });

  it('reports no usage before the first call, and never a negative remainder', () => {
    const account = new TokenAccount(100);
    expect(account.usage()).toBeUndefined();
    account.record(
      'claude-haiku-5-5',
      { inputTokens: 90, outputTokens: 20, cacheReadTokens: 0, cacheWriteTokens: 0 },
      'other',
    );
    expect(account.remaining).toBe(0);
    expect(account.canAfford(0)).toBe(true);
    expect(account.canAfford(1)).toBe(false);
  });
});

describe('SkillLibrary', () => {
  const library = new SkillLibrary(join(repo, 'skills'));
  const outside = mkdtempSync(join(tmpdir(), 'skill-escape-'));
  afterAll(() => {
    rmSync(outside, { recursive: true, force: true });
  });

  it('gives names and descriptions first, then the body and references on demand', () => {
    const [summary] = library.summaries(['accessibility']);
    expect(summary?.name).toBe('accessibility');
    expect(summary?.description).toMatch(/WCAG 2\.2/);
    const body = library.body('accessibility');
    expect(body.startsWith('# Accessibility')).toBe(true);
    expect(body).not.toContain('license: MIT');
    expect(library.reference('accessibility', 'references/WCAG.md').length).toBeGreaterThan(0);
  });

  it('refuses anything outside the skill folder and anything that is not a reference', () => {
    expect(() => library.body('../agents')).toThrow('not a skill name');
    expect(() => library.reference('seo', '../seo/SKILL.md')).toThrow('not a reference file');
    expect(() => library.reference('web-quality-audit', 'scripts/analyze.sh')).toThrow(
      'not a reference file',
    );
    expect(() => library.reference('seo', 'references/MISSING.md')).toThrow('has no references/MISSING.md');
  });

  it('refuses a reference that a link points outside the skill', () => {
    const root = mkdtempSync(join(outside, 'skills-'));
    mkdirSync(join(root, 'demo'));
    writeFileSync(join(root, 'demo', 'SKILL.md'), '---\nname: demo\ndescription: d\n---\nBody\n');
    writeFileSync(join(outside, 'SECRET.md'), 'secret');
    // A junction needs no privilege on Windows and is a plain directory link elsewhere.
    symlinkSync(outside, join(root, 'demo', 'references'), 'junction');
    expect(() => new SkillLibrary(root).reference('demo', 'references/SECRET.md')).toThrow(
      'leaves the folder',
    );
  });
});
