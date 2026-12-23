/**
 * What each source the criteria cite is, in one sentence, so a reader knows
 * whose word they are taking. The names are the catalog's own
 * (`oracle.reference.source`).
 */
export type SourceKind = 'standard' | 'public' | 'research' | 'market';

export const SOURCE_KINDS: Readonly<Record<string, SourceKind>> = {
  'ISO/IEC 25010:2023': 'standard',
  'WCAG 2.2': 'standard',
  'WCAG 2.2 Techniques': 'standard',
  'WAI-ARIA APG': 'standard',
  'W3C WAI Forms Tutorial': 'standard',
  'W3C Mixed Content': 'standard',
  'W3C Long Animation Frames API': 'standard',
  'HTML Living Standard': 'standard',
  'JSON-LD 1.1': 'standard',
  'RFC 9110': 'standard',
  'RFC 9111': 'standard',
  'Unicode UTS #35': 'standard',
  'ANPD, Guia orientativo: Cookies e proteção de dados pessoais (2022)': 'public',
  'U.S. Web Design System': 'public',
  'GOV.UK Design System': 'public',
  'Moshagen and Thielsch, 2010': 'research',
  'Reinecke et al., CHI 2013': 'research',
  'Aalto Interface Metrics': 'research',
  'Better Ads Standards': 'market',
  'OWASP ASVS 5.0': 'market',
  'OWASP Secure Headers Project': 'market',
  'Core Web Vitals': 'market',
  Lighthouse: 'market',
  'web.dev': 'market',
  'Chrome DevTools': 'market',
  'Chrome DevTools performance insights': 'market',
  'Google Search Central': 'market',
  MDN: 'market',
  Playwright: 'market',
  'The Open Graph protocol': 'market',
  'Nielsen Norman Group': 'market',
  'Nielsen Norman Group, Response Times: The 3 Important Limits': 'market',
  'Laws of UX': 'market',
  'Practical Typography': 'market',
};
