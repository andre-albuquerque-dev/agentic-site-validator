/**
 * Validates the agent definitions, the skills and every internal Markdown link.
 * Usage: node scripts/validate-docs.ts [--external]
 * --external also requests every external URL. It needs network access and is
 * not run in CI, because third-party sites fail for reasons outside this repo.
 */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { anchors, checkAgents, checkSkill, linkTargets, scenarioIds, type Problem } from './docs-checks.ts';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const read = (path: string): string => readFileSync(join(root, path), 'utf8');

function markdownFiles(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (['.git', 'node_modules', 'dist', 'coverage'].includes(entry.name)) continue;
    const path = join(dir, entry.name);
    if (entry.isDirectory()) markdownFiles(path, out);
    else if (entry.name.endsWith('.md')) out.push(path);
  }
  return out;
}

const skillNames = readdirSync(join(root, 'skills'), { withFileTypes: true })
  .filter((d) => d.isDirectory())
  .map((d) => d.name)
  .sort();
const problems: Problem[] = [];
for (const dir of skillNames) {
  const path = `skills/${dir}/SKILL.md`;
  if (existsSync(join(root, path))) problems.push(...checkSkill(dir, read(path)));
  else problems.push({ file: path, message: 'missing', level: 'error' });
}
const agentFiles = readdirSync(join(root, 'agents'))
  .filter((f) => f.endsWith('.md') && f !== 'README.md')
  .sort()
  .map((fileName) => ({ fileName, text: read(`agents/${fileName}`) }));
const scenarios = scenarioIds(read('docs/SCENARIOS.md'));
problems.push(...checkAgents(agentFiles, skillNames, scenarios));

const files = markdownFiles(root);
const anchorCache = new Map<string, Set<string>>();
const external = new Map<string, string>();
let internalLinks = 0;
for (const file of files) {
  const from = relative(root, file).replaceAll('\\', '/');
  for (const target of linkTargets(readFileSync(file, 'utf8'))) {
    if (/^https?:\/\//.test(target)) {
      if (!external.has(target)) external.set(target, from);
      continue;
    }
    if (target.startsWith('mailto:')) continue;
    internalLinks++;
    const [path = '', hash] = target.split('#');
    const dest = path ? resolve(dirname(file), decodeURIComponent(path)) : file;
    if (!existsSync(dest)) {
      problems.push({ file: from, message: `broken link ${target} (missing file)`, level: 'error' });
      continue;
    }
    if (hash) {
      const md = statSync(dest).isDirectory() ? join(dest, 'README.md') : dest;
      let set = anchorCache.get(md);
      if (!set && md.endsWith('.md') && existsSync(md)) {
        set = anchors(readFileSync(md, 'utf8'));
        anchorCache.set(md, set);
      }
      if (!set?.has(hash.toLowerCase())) {
        problems.push({ file: from, message: `broken link ${target} (missing anchor)`, level: 'error' });
      }
    }
  }
}

if (process.argv.includes('--external')) {
  const urls = [...external.keys()];
  const status = async (url: string): Promise<string> => {
    for (const method of ['HEAD', 'GET']) {
      try {
        const res = await fetch(url, { method, redirect: 'follow', signal: AbortSignal.timeout(20_000) });
        if (res.ok || method === 'GET') return String(res.status);
      } catch (e) {
        if (method === 'GET') return e instanceof Error ? e.name : 'error';
      }
    }
    return 'error';
  };
  for (let i = 0; i < urls.length; i += 8) {
    const batch = urls.slice(i, i + 8);
    const results = await Promise.all(batch.map(async (url) => [url, await status(url)] as const));
    for (const [url, code] of results) {
      if (code !== '200') {
        problems.push({ file: external.get(url) ?? '', message: `${code} ${url}`, level: 'warning' });
      }
    }
  }
}

const errors = problems.filter((p) => p.level === 'error');
const warnings = problems.filter((p) => p.level === 'warning');
console.log(
  `${skillNames.length} skills, ${agentFiles.length} agent files, ${scenarios.size} scenarios, ` +
    `${files.length} Markdown files, ${internalLinks} internal links, ${external.size} external URLs` +
    (process.argv.includes('--external') ? ' (checked)' : ' (not checked)'),
);
for (const p of warnings) console.log(`warning  ${p.file}: ${p.message}`);
for (const p of errors) console.log(`error    ${p.file}: ${p.message}`);
console.log(errors.length > 0 ? `${errors.length} error(s)` : 'OK: no errors');
process.exitCode = errors.length > 0 ? 1 : 0;
