/** Who usually fixes what a criterion finds, so an owner knows whom to ask. */
import type { Ui } from '../i18n/types.ts';
import { definition } from './report.ts';

export type Role = keyof Ui['roles'];

/** The criteria whose usual fix is not in their group's hands; the rest are development, or design. */
export const ROLES: Readonly<Record<string, Role>> = {
  'visual.images-load': 'content',
  'visual.prices-render': 'content',
  'visual.carousel-slides': 'content',
  'visual.image-sharpness': 'content',
  'visual.image-proportions': 'development',
  'visual.current-markup': 'development',
  'visual.layout-tables': 'development',
  'responsive.touch-targets': 'design',
  'responsive.legible-text': 'design',
  'dom.page-title': 'content',
  'dom.heading-outline': 'content',
  'dom.search-metadata': 'content',
  'dom.share-preview': 'content',
  'dom.fragment-targets': 'content',
  'network.text-compression': 'infrastructure',
  'network.cache-policy': 'infrastructure',
  'network.ttfb': 'infrastructure',
  'network.https': 'infrastructure',
  'network.security-headers': 'infrastructure',
  'network.no-version-disclosure': 'infrastructure',
  'network.redirect-chain': 'infrastructure',
  'performance.image-size': 'content',
  'performance.image-format': 'content',
  'performance.load-capacity': 'infrastructure',
};

export function fixedBy(checkId: string): Role {
  return ROLES[checkId] ?? (definition(checkId)?.design ? 'design' : 'development');
}
