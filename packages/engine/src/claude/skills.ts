/**
 * Reads skills for prompts with progressive disclosure (ADR-0006, ADR-0012):
 * names and descriptions first, a skill's body only when an agent needs it, and
 * a reference file only from that skill's own `references/` folder.
 *
 * Skills are text, never code: nothing here runs a script, and a path that
 * leaves the skill's folder, by `..`, an absolute path or a link, is refused.
 */
import { existsSync, readdirSync, readFileSync, realpathSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { parse } from 'yaml';
import { z } from 'zod';

export interface SkillSummary {
  name: string;
  description: string;
}

const NAME = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const REFERENCE = /^references\/[A-Za-z0-9._-]+\.md$/;
const FRONTMATTER = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/;
const Meta = z.object({ name: z.string(), description: z.string() });

export class SkillLibrary {
  readonly #root: string;

  constructor(skillsDir: string) {
    this.#root = realpathSync(skillsDir);
  }

  /** Every skill folder's name, sorted. */
  names(): string[] {
    return readdirSync(this.#root, { withFileTypes: true })
      .filter((d) => d.isDirectory() && NAME.test(d.name))
      .map((d) => d.name)
      .sort();
  }

  /** Name and description of each skill, for the cached part of a prompt. */
  summaries(names: readonly string[]): SkillSummary[] {
    return names.map((name) => {
      const meta = Meta.parse(parse(this.#frontmatter(name)));
      return { name: meta.name, description: meta.description };
    });
  }

  /** The skill's instructions, without its frontmatter. */
  body(name: string): string {
    return this.#skillFile(name).replace(FRONTMATTER, '').trim();
  }

  /** A reference file of the skill, such as `references/WCAG.md`. */
  reference(name: string, path: string): string {
    if (!REFERENCE.test(path)) throw new Error(`"${path}" is not a reference file of the skill`);
    return this.#read(name, path);
  }

  #frontmatter(name: string): string {
    const match = FRONTMATTER.exec(this.#skillFile(name));
    if (!match) throw new Error(`the skill "${name}" has no frontmatter`);
    return match[1] ?? '';
  }

  #skillFile(name: string): string {
    return this.#read(name, 'SKILL.md');
  }

  /** Reads a file inside the skill's folder, after resolving links. */
  #read(name: string, path: string): string {
    if (!NAME.test(name)) throw new Error(`"${name}" is not a skill name`);
    const file = join(this.#root, name, path);
    if (!existsSync(file)) throw new Error(`the skill "${name}" has no ${path}`);
    const real = realpathSync(file);
    const inside = relative(join(this.#root, name), real);
    if (inside.startsWith('..') || inside.includes(`..${sep}`) || inside === real) {
      throw new Error(`"${path}" leaves the folder of the skill "${name}"`);
    }
    return readFileSync(real, 'utf8');
  }
}
