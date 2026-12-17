/**
 * Validates the agent definitions, the skills and every internal Markdown link.
 * Usage: node scripts/docs/validate.ts [--external]
 * --external also requests every external URL. It needs network access and is
 * not run in CI, because third-party sites fail for reasons outside this repo.
 */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  anchors,
  checkAgents,
  checkSkill,
  checkVendoredSkill,
  linkTargets,
  scenarioIds,
  type Problem,
} from './checks.ts';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const read = (path: string): string => readFileSync(join(root, path), 'utf8');
const checkExternal = process.argv.includes('--external');

function markdownFiles(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (['.git', 'node_modules', 'dist', 'coverage'].includes(entry.name)) continue;
    const path = join(dir, entry.name);
    if (entry.isDirectory()) markdownFiles(path, out);
    else if (entry.name.endsWith('.md')) out.push(path);
  }
  return out;
}

function checkSkills(skillNames: string[], vendored: readonly string[]): Problem[] {
  return [...skillNames, ...vendored].flatMap((dir) => {
    const path = `skills/${dir}/SKILL.md`;
    if (!existsSync(join(root, path))) return [{ file: path, message: 'missing', level: 'error' as const }];
    return vendored.includes(dir) ? checkVendoredSkill(dir, read(path)) : checkSkill(dir, read(path));
  });
}

/** Anchors per Markdown file, read once. */
const anchorCache = new Map<string, Set<string>>();
function anchorsOf(path: string): Set<string> {
  const md = statSync(path).isDirectory() ? join(path, 'README.md') : path;
  let set = anchorCache.get(md);
  if (!set) {
    set = md.endsWith('.md') && existsSync(md) ? anchors(readFileSync(md, 'utf8')) : new Set();
    anchorCache.set(md, set);
  }
  return set;
}

/** Why an internal link is broken, or undefined when it works. */
function brokenLink(file: string, target: string): string | undefined {
  const [path = '', hash] = target.split('#');
  const dest = path ? resolve(dirname(file), decodeURIComponent(path)) : file;
  if (!existsSync(dest)) return 'missing file';
  if (hash && !anchorsOf(dest).has(hash.toLowerCase())) return 'missing anchor';
  return undefined;
}

/** Checks every internal link; collects external URLs with the first file that uses each. */
function checkLinks(
  files: string[],
  vendored: readonly string[],
): {
  problems: Problem[];
  internal: number;
  external: Map<string, string>;
} {
  const problems: Problem[] = [];
  const external = new Map<string, string>();
  let internal = 0;
  const visit = (file: string, from: string, target: string): void => {
    if (/^https?:\/\//.test(target)) {
      if (!external.has(target)) external.set(target, from);
      return;
    }
    if (target.startsWith('mailto:')) return;
    internal++;
    const broken = brokenLink(file, target);
    // Vendored text stays as upstream wrote it (ADR-0006): its broken links are reported, not fixed.
    const level = vendored.some((name) => from.startsWith(`skills/${name}/`)) ? 'warning' : 'error';
    if (broken) problems.push({ file: from, message: `broken link ${target} (${broken})`, level });
  };
  for (const file of files) {
    const from = relative(root, file).replaceAll('\\', '/');
    for (const target of linkTargets(readFileSync(file, 'utf8'))) visit(file, from, target);
  }
  return { problems, internal, external };
}

/** The HTTP status of a URL as text, or the name of the error. HEAD first, then GET. */
async function statusOf(url: string): Promise<string> {
  try {
    const head = await fetch(url, {
      method: 'HEAD',
      redirect: 'follow',
      signal: AbortSignal.timeout(20_000),
    });
    if (head.ok) return String(head.status);
  } catch {
    // Some servers refuse HEAD; GET decides.
  }
  try {
    const get = await fetch(url, { method: 'GET', redirect: 'follow', signal: AbortSignal.timeout(20_000) });
    return String(get.status);
  } catch (e) {
    return e instanceof Error ? e.name : 'error';
  }
}

/** Requests every external URL, eight at a time; anything but 200 is a warning. */
async function checkExternalUrls(external: Map<string, string>): Promise<Problem[]> {
  const problems: Problem[] = [];
  const urls = [...external.keys()];
  for (let i = 0; i < urls.length; i += 8) {
    const batch = urls.slice(i, i + 8);
    const statuses = await Promise.all(batch.map(statusOf));
    batch.forEach((url, n) => {
      const code = statuses[n] ?? 'error';
      if (code !== '200')
        problems.push({ file: external.get(url) ?? '', message: `${code} ${url}`, level: 'warning' });
    });
  }
  return problems;
}

// Vendored skills are upstream's (ADR-0006): the lock names them, and they follow the spec, not our style.
const vendored = Object.keys(
  (JSON.parse(read('skills/skills-lock.json')) as { skills: Record<string, unknown> }).skills,
).sort();
const skillNames = readdirSync(join(root, 'skills'), { withFileTypes: true })
  .filter((d) => d.isDirectory() && !vendored.includes(d.name))
  .map((d) => d.name)
  .sort();
const agentFiles = readdirSync(join(root, 'agents'))
  .filter((f) => f.endsWith('.md') && f !== 'README.md')
  .sort()
  .map((fileName) => ({ fileName, text: read(`agents/${fileName}`) }));
const scenarios = scenarioIds(read('docs/SCENARIOS.md'));
const files = markdownFiles(root);
const links = checkLinks(files, vendored);

const problems = [
  ...checkSkills(skillNames, vendored),
  ...checkAgents(agentFiles, skillNames, scenarios, vendored),
  ...links.problems,
  ...(checkExternal ? await checkExternalUrls(links.external) : []),
];

const errors = problems.filter((p) => p.level === 'error');
const warnings = problems.filter((p) => p.level === 'warning');
console.log(
  `${skillNames.length} project skills, ${vendored.length} vendored, ${agentFiles.length} agent files, ${scenarios.size} scenarios, ` +
    `${files.length} Markdown files, ${links.internal} internal links, ${links.external.size} external URLs` +
    (checkExternal ? ' (checked)' : ' (not checked)'),
);
for (const p of warnings) console.log(`warning  ${p.file}: ${p.message}`);
for (const p of errors) console.log(`error    ${p.file}: ${p.message}`);
console.log(errors.length > 0 ? `${errors.length} error(s)` : 'OK: no errors');
process.exitCode = errors.length > 0 ? 1 : 0;
