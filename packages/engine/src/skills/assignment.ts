/**
 * Which skills each agent loads (ADR-0012): the `skills` block of its
 * definition in agents/*.md. `always` skills load on every page; a `when`
 * skill loads when the site profile meets its condition, which needs no model.
 * Skills shape how Claude reasons, so they are assigned only when Claude is on.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parse } from 'yaml';
import { z } from 'zod';
import { meetsCondition, type ConditionFacts } from '../profile/conditions.ts';
import type { SkillRef, SpecialistId } from '../schemas/contract.ts';

/** The one skill no agent goes without (ADR-0013). */
export const ALWAYS_LOADED = 'privacy-guard';

const SkillRules = z.object({
  id: z.string(),
  skills: z.object({
    always: z.array(z.string()),
    when: z.record(z.string(), z.array(z.string())).optional(),
  }),
});

export interface AgentSkillRules {
  always: readonly string[];
  when: Readonly<Record<string, readonly string[]>>;
}

const FRONTMATTER = /^---\r?\n([\s\S]*?)\r?\n---/;

/** The skill rules of one agent definition. */
export function rulesOf(text: string): AgentSkillRules {
  const data = SkillRules.parse(parse(FRONTMATTER.exec(text)?.[1] ?? ''));
  return { always: data.skills.always, when: data.skills.when ?? {} };
}

/** The skill rules of each agent, read from the agents folder. */
export function loadSkillRules(agentsDir: string, agentIds: readonly string[]): Map<string, AgentSkillRules> {
  return new Map(agentIds.map((id) => [id, rulesOf(readFileSync(join(agentsDir, `${id}.md`), 'utf8'))]));
}

/** Names of the vendored skills, from skills/skills-lock.json (ADR-0006). */
export function vendoredSkills(skillsDir: string): Set<string> {
  const lock = z
    .object({ skills: z.record(z.string(), z.unknown()) })
    .parse(JSON.parse(readFileSync(join(skillsDir, 'skills-lock.json'), 'utf8')));
  return new Set(Object.keys(lock.skills));
}

/** The skills one agent loads on this page, each with its source and why, in the definition's order. */
export function assignSkills(
  agentId: SpecialistId,
  rules: AgentSkillRules,
  facts: ConditionFacts,
  vendored: ReadonlySet<string>,
): SkillRef[] {
  const assigned = new Map<string, string>([[ALWAYS_LOADED, 'always loaded: no agent goes without it']]);
  for (const name of rules.always) if (!assigned.has(name)) assigned.set(name, `always loaded by ${agentId}`);
  for (const [condition, names] of Object.entries(rules.when)) {
    if (!meetsCondition(condition, facts)) continue;
    for (const name of names) if (!assigned.has(name)) assigned.set(name, `the page meets ${condition}`);
  }
  return [...assigned].map(([name, reason]) => ({
    name,
    source: vendored.has(name) ? 'vendored' : 'project',
    reason,
  }));
}
