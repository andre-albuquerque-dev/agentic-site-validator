/** Permissive licenses compatible with distributing this project under Apache-2.0. */
export const ALLOWED_LICENSES = new Set([
  '0BSD',
  'Apache-2.0',
  'BlueOak-1.0.0',
  'BSD-2-Clause',
  'BSD-3-Clause',
  'CC-BY-4.0',
  'CC0-1.0',
  'ISC',
  'MIT',
  'MIT-0',
  'Python-2.0',
  'Unlicense',
]);

/**
 * Reviewed exceptions: packages allowed despite a license outside the list, each
 * with the reason. Keep this list short and review every addition.
 */
export const LICENSE_EXCEPTIONS: Readonly<Record<string, { license: string; reason: string }>> = {
  lightningcss: {
    license: 'MPL-2.0',
    reason:
      'Build-time CSS tool used by Vite, unmodified and not distributed; MPL-2.0 is file-level copyleft.',
  },
  'axe-core': {
    license: 'MPL-2.0',
    reason:
      'Accessibility rules engine (the one Lighthouse uses), run unmodified inside the page under test; MPL-2.0 is file-level copyleft, so it does not reach our code.',
  },
  '@fontsource-variable/atkinson-hyperlegible': {
    license: 'OFL-1.1',
    reason:
      'The fonts of the UI and of the exported report, unmodified; the SIL Open Font License covers the font files only and allows bundling and embedding them in any document or software.',
  },
};

/** An exception also covers the package's platform binaries, such as lightningcss-win32-x64-msvc. */
function exceptionFor(name: string): { license: string } | undefined {
  const base = Object.keys(LICENSE_EXCEPTIONS).find((key) => name === key || name.startsWith(`${key}-`));
  return base === undefined ? undefined : LICENSE_EXCEPTIONS[base];
}

export interface InstalledPackage {
  name?: string;
  version?: string;
  license?: string | { type?: string };
  licenses?: { type?: string }[];
  location?: string;
}

/** The license expression a package declares, or "UNKNOWN". */
export function licenseOf(pkg: InstalledPackage): string {
  if (typeof pkg.license === 'string' && pkg.license.trim()) return pkg.license.trim();
  if (typeof pkg.license === 'object' && pkg.license.type) return pkg.license.type;
  const legacy = pkg.licenses?.map((l) => l.type).filter(Boolean);
  if (legacy && legacy.length > 0)
    return legacy.length === 1 ? String(legacy[0]) : `(${legacy.join(' OR ')})`;
  return 'UNKNOWN';
}

/**
 * True when an SPDX expression is satisfied by allowed licenses: every term of an
 * AND, and at least one term of an OR. Parentheses are supported; WITH exceptions are not.
 */
export function isAllowed(expression: string): boolean {
  const tokens = expression
    .replace(/[()]/g, (p) => ` ${p} `)
    .trim()
    .split(/\s+/);
  let i = 0;
  const parseOr = (): boolean => {
    let ok = parseAnd();
    while (tokens[i] === 'OR') {
      i++;
      ok = parseAnd() || ok;
    }
    return ok;
  };
  const parseAnd = (): boolean => {
    let ok = parseTerm();
    while (tokens[i] === 'AND') {
      i++;
      ok = parseTerm() && ok;
    }
    return ok;
  };
  const parseTerm = (): boolean => {
    const token = tokens[i++];
    if (token === '(') {
      const ok = parseOr();
      i++;
      return ok;
    }
    return token !== undefined && ALLOWED_LICENSES.has(token);
  };
  const result = parseOr();
  return result && i === tokens.length;
}

/** Checks installed third-party packages; the project's own workspaces are skipped. */
export function checkLicenses(packages: InstalledPackage[]): {
  checked: number;
  rejected: { name: string; version: string; license: string }[];
} {
  const thirdParty = packages.filter((p) => p.location?.includes('node_modules'));
  const rejected = thirdParty
    .map((p) => ({ name: p.name ?? '?', version: p.version ?? '?', license: licenseOf(p) }))
    .filter((p) => !isAllowed(p.license) && exceptionFor(p.name)?.license !== p.license);
  return { checked: thirdParty.length, rejected };
}
