/**
 * Names other sites and tells which ones measure or track visitors, with the
 * Third Party Web dataset (https://github.com/patrickhulce/third-party-web,
 * MIT), the one Lighthouse uses to group third parties. Whose request it is
 * stays decided by registrable domain (partyOf); the dataset only names it.
 */
import thirdPartyWeb from 'third-party-web/nostats-subset.js';
import { hostOf } from '../core/urls.ts';
import { siteOf } from '../profile/classify.ts';

/**
 * The dataset's categories whose services measure or track visitors, in the
 * dataset's own words: advertising "serving or measuring", analytics that
 * "measure or track users and their actions", and social media widgets.
 */
const TRACKING: Readonly<Record<string, string>> = {
  ad: 'Advertising',
  analytics: 'Analytics',
  social: 'Social media',
};

export interface ThirdParty {
  /** The entity's name in the dataset, or the registrable domain when the dataset does not know it. */
  name: string;
  /** What the service does, when it measures or tracks visitors. */
  tracking?: string;
}

/** The service behind a URL. */
export function thirdPartyOf(url: string): ThirdParty {
  const entity = thirdPartyWeb.getEntity(url);
  if (!entity) return { name: siteOf(hostOf(url) ?? '') || url };
  const tracking = TRACKING[entity.category];
  return tracking ? { name: entity.name, tracking } : { name: entity.name };
}
