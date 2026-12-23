/**
 * Skill conditions (ADR-0012): the keys of `skills.when` in an agent
 * definition, such as `feature:search` or `language:not-en`, and whether a
 * profile meets one. The vocabulary is what reconnaissance can conclude, so a
 * condition no profile can meet fails the docs check (scripts/docs) instead of
 * leaving a skill that never loads.
 *
 * | Condition | Met when |
 * |---|---|
 * | `page-type:<type>` | the page type is `<type>`, such as `store` |
 * | `feature:<name>` | the profile lists the feature, such as `search` |
 * | `rendering:<mode>` | the rendering mode is `server` or `client` |
 * | `tech:<id>` | a detected technology has that id, such as `nextjs` |
 * | `language:<code>` | the declared or the read language is `<code>`, such as `pt` |
 * | `language:not-<code>` | the declared or the read language is another one |
 * | `target:verified` | the user verified ownership of the target (ADR-0004) |
 */
import { PageType, Rendering, type SiteProfile } from '../schemas/contract.ts';
import { primaryLanguage } from './language.ts';
import { FEATURE_NAMES, TECH_IDS, techId } from './probes.ts';

/** What a condition is checked against. */
export interface ConditionFacts {
  profile: SiteProfile;
  /** Whether the user verified ownership of the target (ADR-0004). */
  targetVerified: boolean;
}

const VALUES: Readonly<Record<string, readonly string[]>> = {
  'page-type': PageType.options,
  feature: FEATURE_NAMES,
  rendering: Rendering.options,
  tech: TECH_IDS,
  target: ['verified'],
};

const LANGUAGE = /^(not-)?[a-z]{2,3}$/;

/** Why no profile can meet the condition, or undefined when the condition is valid. */
export function conditionProblem(condition: string): string | undefined {
  const [kind = '', value = ''] = condition.split(/:(.*)/s);
  if (kind === 'language') {
    return LANGUAGE.test(value) ? undefined : `"${value}" is not a language code such as pt or not-en`;
  }
  const values = VALUES[kind];
  if (!values) return `"${kind}" is not one of ${[...Object.keys(VALUES), 'language'].join(', ')}`;
  return values.includes(value) ? undefined : `${kind} "${value}" is not one of ${values.join(', ')}`;
}

/** Whether the profile meets the condition. An invalid condition is never met. */
export function meetsCondition(condition: string, { profile, targetVerified }: ConditionFacts): boolean {
  if (conditionProblem(condition)) return false;
  const [kind, value = ''] = condition.split(/:(.*)/s);
  switch (kind) {
    case 'page-type':
      return profile.pageType === value;
    case 'feature':
      return profile.features.includes(value);
    case 'rendering':
      return profile.rendering === value;
    case 'tech':
      return profile.technologies.some((name) => techId(name) === value);
    case 'language': {
      const languages = pageLanguages(profile);
      const other = value.startsWith('not-') ? value.slice('not-'.length) : undefined;
      return other ? languages.some((l) => l !== other) : languages.includes(value);
    }
    default:
      return targetVerified;
  }
}

/** The page's languages as primary subtags, such as `pt`: the declared one and the one its text reads as. */
export function pageLanguages({ language }: Pick<SiteProfile, 'language'>): string[] {
  const declared = language.declared ? primaryLanguage(language.declared) : undefined;
  return [...new Set([declared, language.text].filter((l) => l !== undefined))];
}
