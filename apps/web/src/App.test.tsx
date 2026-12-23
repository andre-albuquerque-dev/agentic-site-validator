/** The screens as text: what each one says, in both languages, and the file the report is saved as. */
import { bandOf, DESIGN_SHARE, SEVERITY_SHARE } from '@agentic-site-validator/engine/rubric';
import type { ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { App, isRoute } from './App.tsx';
import { Example } from './home/Example.tsx';
import { Sections } from './home/Sections.tsx';
import { looksComplete, newToken, proofLocation, startOptions } from './home/StartForm.tsx';
import { copy as en } from './i18n/copy.en.ts';
import { copy as pt } from './i18n/copy.pt.ts';
import { CopyProvider } from './i18n/copy.tsx';
import type { ReportSummary } from './lib/api.ts';
import { anchorOf, CRITERIA, definition, problemsOf, facetsOf } from './lib/report.ts';
import { href, parseRoute } from './lib/route.ts';
import { escapeHtml, reportHtml } from './report/export-html.tsx';
import { ReportView } from './report/ReportView.tsx';
import { report, verdict, withResults, withVerdict } from './testing/sample.ts';

const ID = report.runId;
const inEnglish = (node: ReactNode) => renderToStaticMarkup(<CopyProvider copy={en}>{node}</CopyProvider>);
const inPortuguese = (node: ReactNode) => renderToStaticMarkup(<CopyProvider copy={pt}>{node}</CopyProvider>);
/** The text a reader sees, without tags. */
const textOf = (markup: string) =>
  markup
    .replaceAll(/<[^>]+>/g, ' ')
    .replaceAll('&quot;', '"')
    .replaceAll('&#x27;', "'")
    .replaceAll('&amp;', '&')
    .replaceAll(/\s+/g, ' ');

describe('routes', () => {
  it('reads and writes the three screens, and sends anything else home', () => {
    expect(parseRoute(`#/runs/${ID}`)).toEqual({ name: 'run', runId: ID });
    expect(parseRoute(`#/reports/${ID}`)).toEqual({ name: 'report', runId: ID });
    for (const hash of ['', '#/', '#/runs/x', '#/reports/../x', `#/runs/${ID}/extra`])
      expect(parseRoute(hash)).toEqual({ name: 'home' });
    expect(href({ name: 'report', runId: ID })).toBe(`#/reports/${ID}`);
    expect(parseRoute(href({ name: 'run', runId: ID }))).toEqual({ name: 'run', runId: ID });
  });

  it('carries an address to grade again to the start page', () => {
    const again = { name: 'home', url: 'https://shop.example/p?a=1&b=2#top' } as const;
    expect(parseRoute(href(again))).toEqual(again);
    expect(renderToStaticMarkup(<App copy={en} initialHash={href(again)} />)).toContain(
      'value="https://shop.example/p?a=1&amp;b=2#top"',
    );
  });

  it('treats a hash that is not a route as an anchor on the screen', () => {
    expect(isRoute('#problem-dom.page-title')).toBe(false);
    expect(isRoute('#/')).toBe(true);
    expect(isRoute('')).toBe(true);
  });
});

describe('the start page', () => {
  it.each([
    ['Portuguese', pt],
    ['English', en],
  ])('asks the question, takes the address and says what a visitor gets, in %s', (_, copy) => {
    const text = textOf(renderToStaticMarkup(<App copy={copy} />));
    const { home, bar } = copy.ui;
    const parts = [
      home.title,
      home.field,
      home.scope.title,
      home.receive.title,
      home.why.title,
      home.how.title,
      home.who.title,
      home.basis.title,
      home.faq.title,
      home.last.title,
    ];
    const at = parts.map((part) => text.indexOf(part));
    expect(at.every((i) => i >= 0)).toBe(true);
    expect(at).toEqual([...at].sort((a, b) => a - b));
    expect(text).toContain(`${String(CRITERIA)} crit`);
    expect(text).toContain(bar.otherName);
  });

  it('grades its made-up example by the rules', () => {
    const text = textOf(inEnglish(<Example />));
    const { major, minor } = SEVERITY_SHARE;
    const technical = Math.floor(100 * (1 - major) * (1 - minor));
    expect(text).toContain(`${bandOf(technical)} Technical ${String(technical)} of 100`);
    expect(en.ui.home.example.notes.map((n) => n.cost)).toEqual([
      `−${String(Math.round(100 * major))} technical`,
      '−8 design',
      `−20 design, −${String(Math.round(100 * minor))} technical`,
    ]);
    // Each within what one criterion can take, and together what the grade shows.
    expect(20).toBeLessThanOrEqual(100 * DESIGN_SHARE.major);
    expect(8).toBeLessThanOrEqual(100 * DESIGN_SHARE.minor);
    expect(text).toContain(`${bandOf(100 - 20 - 8)} Design ${String(100 - 20 - 8)} of 100`);
  });

  it('tells its sample failure with the points it would cost alone', () => {
    expect(definition('dom.accessible-names')?.severity).toBe('major');
    const text = textOf(inEnglish(<Sections />));
    expect(text).toContain(`−${String(100 * SEVERITY_SHARE.major)} points`);
    expect(text).toContain(en.checks['dom.accessible-names']?.problem);
  });
});

describe('starting an evaluation', () => {
  it('proves ownership with 32 hexadecimal characters, published at the site’s root', () => {
    expect(newToken((n) => new Uint8Array(n).fill(171))).toBe('ab'.repeat(16));
    expect(newToken()).toMatch(/^[0-9a-f]{32}$/);
    expect(proofLocation('shop.example/p', 'ab')).toBe('https://shop.example/agentic-site-validator-ab.txt');
    expect(proofLocation('http://127.0.0.1:8080/x', 'ab')).toBe(
      'http://127.0.0.1:8080/agentic-site-validator-ab.txt',
    );
    expect(proofLocation('http://[bad', 'ab')).toBeUndefined();
  });

  it('tells an address from a word before asking the server', () => {
    for (const address of [
      'www.site.com.br',
      'https://a.b/c',
      'localhost:3000',
      '127.0.0.1',
      'http://[::1]/',
    ])
      expect(looksComplete(address), address).toBe(true);
    for (const word of ['mysite', 'my site.com', 'https://', '.com', 'http://x'])
      expect(looksComplete(word), word).toBe(false);
  });

  it('asks for nothing that was not chosen, and for Claude’s eye only along with Claude', () => {
    const none = { loadTest: false, token: '', local: false, claude: false, designReview: false };
    expect(startOptions(none, 'pt')).toEqual({ language: 'pt' });
    expect(startOptions({ ...none, token: 'ab', designReview: true }, 'en')).toEqual({ language: 'en' });
    expect(
      startOptions({ ...none, loadTest: true, token: 'ab', claude: true, designReview: true }, 'en'),
    ).toEqual({
      language: 'en',
      loadTest: true,
      ownershipToken: 'ab',
      claude: true,
      designReview: true,
    });
  });
});

describe('the report card', () => {
  const markup = inEnglish(<ReportView report={report} deletesAt="2027-01-16T10:00:00.000Z" />);
  const text = textOf(markup);

  it('answers first: both grades, what weighs the most, then where to start, the parts and the method', () => {
    const { report: words } = en.ui;
    const parts = [
      words.design,
      words.technical,
      words.priorities.lead,
      words.designPart.lead,
      words.technicalPart.failedLead,
      words.technicalPart.toCheckLead,
      words.method.lead,
      words.record.privacy,
    ];
    const at = parts.map((part) => text.indexOf(part));
    expect(at.every((i) => i >= 0)).toBe(true);
    expect(at).toEqual([...at].sort((a, b) => a - b));
    expect(text).toContain(`${String(verdict.design.score)} of 100`);
    expect(text).toContain(`${String(verdict.technical.score)} of 100`);
  });

  it('is text: it holds no image of the site', () => {
    expect(markup).not.toMatch(/<(img|picture|video|canvas|image)\b/);
  });

  it('explains where to start in full: what happens, how to fix it, against what and on whose word', () => {
    const start = textOf(
      markup.slice(markup.indexOf('id="start-title"'), markup.indexOf('id="design-title"')),
    );
    const costliest = verdict.technical.losses[0]?.checkId ?? '';
    const words = en.checks[costliest];
    expect(start).toContain(words?.problem);
    expect(start).toContain(words?.why);
    expect(start).toContain(`${en.ui.report.explained.fix}. ${words?.fix ?? ''}`);
    expect(start).toContain(`${words?.measure ?? ''}: 3; expected none.`);
    expect(start).toContain('Based on: ');
    expect(start).toContain('Who usually fixes it: development.');
  });

  it('says it in the reader’s language', () => {
    const own = textOf(inPortuguese(<ReportView report={report} />));
    expect(own).toContain(pt.checks['network.requests-complete']?.why);
    expect(own).toContain('Com estas 5 correções');
    expect(own).not.toContain(en.ui.report.priorities.lead);
  });

  it('says by kind what looked like personal data and was covered', () => {
    const told = (redactions: Record<string, number>) => {
      const shown = { ...report, privacy: { ...report.privacy, redactions } };
      return [inEnglish, inPortuguese].map((say) => textOf(say(<ReportView report={shown} />)));
    };
    const [english, portuguese] = told({ phone: 18, 'bearer-token': 2, jwt: 1, email: 1, ip: 0 });
    expect(english).toContain(en.ui.report.record.covered('18 phone numbers, 3 credentials, and 1 email'));
    expect(portuguese).toContain(pt.ui.report.record.covered('18 telefones, 3 credenciais e 1 e-mail'));
    expect(told({})[0]).toContain(en.ui.report.record.nothingCovered);
  });

  it('has a place for every problem, and every link within the page leads to one', () => {
    const whole = reportHtml({ report, copy: en, css: '' });
    const ids = new Set([...whole.matchAll(/\sid="([^"]+)"/g)].map(([, id]) => id));
    const { failed, toCheck, free } = problemsOf(report);
    const designs = facetsOf(report).flatMap((f) => f.improve);
    for (const { checkId } of [...failed, ...toCheck, ...free, ...designs])
      expect(ids).toContain(anchorOf(checkId));
    for (const [, to] of whole.matchAll(/href="#([^"]+)"/g)) expect(ids).toContain(to);
  });

  it('warns when too little reached a result, and only then', () => {
    expect(markup).not.toContain('low-coverage');
    const coverage = { numerator: 72, denominator: 110, value: 0.655 };
    const thin = withVerdict({ technical: { coverage, held: 'coverage', grade: 'B', score: 89 } });
    const warned = inEnglish(<ReportView report={thin} />);
    expect(textOf(warned)).toContain('Only 72 of 110 checks reached a result');
    expect(textOf(warned)).toContain('it goes no higher than B');
    const none = withVerdict({ technical: { coverage, held: 'coverage', grade: null, score: null } });
    expect(textOf(inEnglish(<ReportView report={none} />))).toContain('there is no technical grade');
  });

  it('names an area that could not be evaluated beside the grade it is missing from', () => {
    const { score } = verdict.technical;
    const partial = withVerdict({ technical: { missing: ['responsive'], score } });
    expect(textOf(inPortuguese(<ReportView report={partial} />))).toContain('Celular e outras telas');
  });

  it('says how the grades moved since the last evaluation', () => {
    const previous: ReportSummary = {
      runId: ID,
      url: report.url,
      status: 'completed',
      technical: { grade: 'F', score: 41 },
      design: { grade: 'F', score: verdict.design.score },
      startedAt: '2026-12-01T10:00:00.000Z',
      finishedAt: '2026-12-01T10:01:00.000Z',
      deletesAt: '2026-12-31T10:00:00.000Z',
    };
    const since = textOf(inEnglish(<ReportView report={report} previous={previous} />));
    expect(since).toContain(
      `Since the evaluation of December 1, 2026: design grade unchanged (${String(verdict.design.score)}) and technical grade from 41 to ${String(verdict.technical.score)}.`,
    );
  });

  it('tells a run the site turned away what happened and what to do', () => {
    const blocked = {
      ...withResults([]),
      agents: [],
      verdict: null,
      status: 'blocked',
      reason: 'bot-challenge: a check',
    };
    const said = textOf(inEnglish(<ReportView report={blocked as typeof report} />));
    expect(said).toContain(en.ui.report.ended.blocked);
    expect(said).toContain(en.ui.report.causes.robots);
    expect(said).not.toContain(en.ui.report.priorities.title);
  });

  it('says a report from an earlier version was graded again, and has no design to show', () => {
    const old = withVerdict({
      regraded: { grade: 'A', score: 92 },
      design: { grade: null, score: null, measured: null, facets: [] },
    });
    const said = textOf(inEnglish(<ReportView report={old} />));
    expect(said).toContain('which gave A, 92 of 100');
    expect(said).toContain(en.ui.report.designMeaning.notYet);
    expect(said).not.toContain(en.ui.report.designPart.lead);
  });
});

describe('what Claude wrote', () => {
  const letter = {
    language: 'en' as const,
    sentences: [
      {
        text: 'Three files never arrive, and the page looks broken.',
        cites: ['network.requests-complete#1'],
      },
    ],
  };
  const review = {
    model: 'claude-opus-5-6',
    language: 'en' as const,
    impression: 'The page reads like a draft.',
    facets: [{ facet: 'craft' as const, score: 30, comment: 'The browser’s own font gives it away.' }],
    strengths: ['It is calm.'],
    problems: [
      { title: 'No picture', where: 'at the top', why: 'Nothing shows the product.', suggestion: 'Add one.' },
    ],
  };
  const facets = verdict.design.facets.map((f) => (f.facet === 'craft' ? { ...f, reviewed: 30 } : f));
  const written = withVerdict({
    letter,
    design: { review, reviewed: 30, facets },
  });

  it('is told with what it cost: the agents, the letter and the review together', () => {
    const spent = (costUsd: number) => ({
      calls: 1,
      inputTokens: 0,
      outputTokens: 0,
      cacheReadTokens: 0,
      cacheWriteTokens: 0,
      costUsd,
      escalations: 0,
      refusals: 0,
    });
    const paid = withVerdict({ llm: spent(0.02), design: { review, reviewed: 30, facets, llm: spent(0.1) } });
    const run = {
      ...paid,
      agents: paid.agents.map((agent, i) => (i < 2 ? { ...agent, llm: spent(0.0125) } : agent)),
      privacy: { ...paid.privacy, claudeUsed: true },
    };
    const { record } = en.ui.report;
    const said = textOf(inEnglish(<ReportView report={run} />));
    expect(said).toContain(`${record.claudeOn} ${record.claudeImages} ${record.claudeCost('US$0.15')}`);
    const free = textOf(inEnglish(<ReportView report={report} />));
    expect(free).toContain(record.claudeOff);
    expect(free).not.toContain('US$');
  });

  it('opens the report in the language it was written in, and says who wrote it', () => {
    const own = textOf(inEnglish(<ReportView report={written} />));
    expect(own).toContain(letter.sentences[0]?.text);
    expect(own).toContain(en.ui.report.summary.byClaude);
    expect(textOf(inPortuguese(<ReportView report={written} />))).not.toContain(letter.sentences[0]?.text);
  });

  it('gives its opinion of the design beside the measures, marked as its own', () => {
    const own = textOf(inEnglish(<ReportView report={written} />));
    for (const said of [review.impression, 'It is calm.', 'No picture', 'at the top', 'Claude: 30 of 100'])
      expect(own).toContain(said);
    expect(own).toContain('An opinion written by Claude (claude-opus-5-6)');
    expect(own).toContain(en.ui.report.record.claudeImages);
  });
});

describe('the exported file', () => {
  const html = reportHtml({
    report,
    copy: pt,
    css: 'body{color:red}</style><script>x</script>',
    deletesAt: '2027-01-16T10:00:00.000Z',
  });

  it('loads nothing from anywhere, runs nothing and carries its styles', () => {
    expect(html.startsWith('<!doctype html>\n<html lang="pt-BR">')).toBe(true);
    expect(html).toContain(`content="default-src 'none'; style-src 'unsafe-inline'; font-src data:"`);
    expect(html).toContain('<style>body{color:red}<\\/style><script>x</script></style>');
    expect(html.split('</style>')).toHaveLength(2);
    // Links to standards stay clickable; nothing is loaded, so no element has a source.
    expect(html).not.toMatch(/\ssrc=/);
  });

  it('holds what the app keeps folded, since no script will open it, and leaves out what needs the server', () => {
    const page = textOf(inPortuguese(<ReportView report={report} />));
    const file = textOf(html);
    const proof = 'Request failed';
    expect(page.length).toBeLessThan(file.length);
    expect(file).toContain(pt.ui.report.record.criterion);
    expect(page).not.toContain(pt.ui.report.record.criterion);
    expect(file.includes(proof)).toBe(true);
    expect(file).not.toContain(pt.ui.report.record.exportsNote);
    expect(file).not.toContain(pt.ui.bar.otherName);
  });

  it('escapes what it writes into the head', () => {
    expect(escapeHtml('<a href="x">&</a>')).toBe('&lt;a href=&quot;x&quot;&gt;&amp;&lt;/a&gt;');
  });
});
