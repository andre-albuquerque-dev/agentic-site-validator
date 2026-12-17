/**
 * Skills as a tool (ADR-0031): the prompt lists an agent's skills by name and
 * description, and Claude loads a body, or one of its reference files, only
 * when the task needs it. The tool serves only the skills the agent was given
 * for this run (ADR-0012), drafts included, and reads nothing else.
 */
import { z } from 'zod';
import type { SkillRef } from '../schemas/contract.ts';
import type { SkillDraft } from '../schemas/messages.ts';
import type { SkillLibrary } from './skills.ts';
import type { ClaudeTool } from './tools.ts';

export interface SkillSource {
  library: SkillLibrary;
  /** This run's drafts, by name. */
  drafts: ReadonlyMap<string, SkillDraft>;
}

const FRONTMATTER = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/;
const LoadSkill = z.strictObject({
  name: z.string(),
  /** A reference file of the skill, such as references/WCAG.md. */
  reference: z.string().optional(),
});

/** One line per skill: what the prompt lists. */
export function skillList(skills: readonly SkillRef[], source: SkillSource): string {
  return skills.map((s) => `- ${s.name}: ${describe(s, source)}`).join('\n');
}

function describe(skill: SkillRef, { library, drafts }: SkillSource): string {
  const draft = drafts.get(skill.name);
  if (draft) {
    const quoted = /^description: (".*")$/m.exec(FRONTMATTER.exec(draft.text)?.[1] ?? '')?.[1];
    return quoted ? String(JSON.parse(quoted)) : draft.reason;
  }
  return library.summaries([skill.name])[0]?.description ?? '';
}

/** The `load_skill` tool for one agent's skills. */
export function skillTool(skills: readonly SkillRef[], source: SkillSource): ClaudeTool {
  const allowed = new Set(skills.map((s) => s.name));
  return {
    name: 'load_skill',
    description:
      'Loads the instructions of one of your skills, or one reference file the skill names, such as references/WCAG.md. ' +
      'Load a skill only when its description matches a finding you are explaining.',
    input: LoadSkill,
    run: (input) => {
      const { name, reference } = LoadSkill.parse(input);
      if (!allowed.has(name)) throw new Error(`"${name}" is not one of your skills`);
      const draft = source.drafts.get(name);
      if (draft) {
        if (reference) throw new Error('a drafted skill has no reference files');
        return draft.text.replace(FRONTMATTER, '').trim();
      }
      return reference ? source.library.reference(name, reference) : source.library.body(name);
    },
  };
}
