/**
 * Each agent's Claude settings, read from the `claude` block of its definition
 * in agents/*.md (ADR-0014), so model, effort and budget change without code.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse } from 'yaml';
import { z } from 'zod';
import { MODELS } from './pricing.ts';

const Effort = z.enum(['low', 'medium', 'high', 'xhigh', 'max']);
export type Effort = z.infer<typeof Effort>;
const Model = z.enum(MODELS);
const Tokens = z.int().positive();

const ClaudeBlock = z.object({
  model: Model,
  effort: Effort,
  'effort-by-task': z.record(z.string(), Effort).optional(),
  thinking: z.literal('adaptive'),
  'max-output-tokens': Tokens,
  'token-budget': Tokens,
  escalation: z.strictObject({ model: Model, effort: Effort }).optional(),
});

export interface ClaudeRole {
  agentId: string;
  model: z.infer<typeof Model>;
  effort: Effort;
  effortByTask: Readonly<Record<string, Effort>>;
  maxOutputTokens: number;
  tokenBudget: number;
  escalation?: { model: z.infer<typeof Model>; effort: Effort };
}

const FRONTMATTER = /^---\r?\n([\s\S]*?)\r?\n---/;

/** The role in one agent definition, or undefined when the file has no `claude` block. */
export function roleOf(text: string): ClaudeRole | undefined {
  const match = FRONTMATTER.exec(text);
  if (!match) throw new Error('the agent definition has no frontmatter');
  const data = z.object({ id: z.string(), claude: ClaudeBlock.optional() }).parse(parse(match[1] ?? ''));
  const claude = data.claude;
  if (!claude) return undefined;
  return {
    agentId: data.id,
    model: claude.model,
    effort: claude.effort,
    effortByTask: claude['effort-by-task'] ?? {},
    maxOutputTokens: claude['max-output-tokens'],
    tokenBudget: claude['token-budget'],
    ...(claude.escalation ? { escalation: claude.escalation } : {}),
  };
}

/** Every role in the agents folder, by agent id. */
export function loadRoles(agentsDir: string): Map<string, ClaudeRole> {
  const roles = new Map<string, ClaudeRole>();
  for (const file of readdirSync(agentsDir)) {
    if (!file.endsWith('.md') || file === 'README.md' || file === 'shared.md') continue;
    const role = roleOf(readFileSync(join(agentsDir, file), 'utf8'));
    if (role) roles.set(role.agentId, role);
  }
  return roles;
}

/** A definition's text without its frontmatter: what goes in the prompt. */
export const bodyOf = (text: string): string => text.replace(FRONTMATTER, '').trim();

/** agents/shared.md and each agent's definition, as prompt text. */
export function loadDefinitions(agentsDir: string): { shared: string; definitions: Map<string, string> } {
  const definitions = new Map<string, string>();
  for (const role of loadRoles(agentsDir).keys()) {
    definitions.set(role, bodyOf(readFileSync(join(agentsDir, `${role}.md`), 'utf8')));
  }
  return { shared: bodyOf(readFileSync(join(agentsDir, 'shared.md'), 'utf8')), definitions };
}

/** The repository's agents folder, from src/claude or dist/claude alike. */
export const AGENTS_DIR = fileURLToPath(new URL('../../../../agents', import.meta.url));
/** The repository's skills folder. */
export const SKILLS_DIR = fileURLToPath(new URL('../../../../skills', import.meta.url));

/** The effort for a task: the role's per-task value, else its default. */
export const effortFor = (role: ClaudeRole, task?: string): Effort =>
  (task === undefined ? undefined : role.effortByTask[task]) ?? role.effort;
