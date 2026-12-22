import { DEVICES, type BusEvent, type CheckStatus, type Report } from '@agentic-site-validator/engine';
import { CHECKS } from '@agentic-site-validator/engine/catalog';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { App, isRoute } from './App.tsx';
import { clock, DEVICE_LABEL, DEVICE_ORDER, duration, percent, shortUrl } from './lib/format.ts';
import { EMPTY, fold, foldAll, MAX_RECENT_CHECKS } from './lib/live.ts';
import {
  checkRows,
  byCharacteristic,
  deviceMatrix,
  incidentViews,
  anchorsOf,
  oracleOf,
  worst,
  definition,
} from './lib/report-views.ts';
import { href, parseRoute } from './lib/route.ts';
import { areaViews, bands, contributions } from './lib/scoring-views.ts';
import { escapeHtml, reportHtml } from './report/export-html.tsx';
import { ReportView } from './report/ReportView.tsx';
import { newToken, proofLocation } from './screens/Home.tsx';
import fixture from './testing/report.fixture.json' with { type: 'json' };

/** A real report: the fixture's defects page, run by the six agents (apps/web/src/testing). */
const report = fixture as unknown as Report;
const ID = '0f3a7c2e-1b4d-4e8a-9c6f-2d5b8a1e7f30';

describe('routes', () => {
  it('reads and writes the three screens, and sends anything else home', () => {
    expect(parseRoute(`#/runs/${ID}`)).toEqual({ name: 'run', runId: ID });
    expect(parseRoute(`#/reports/${ID}`)).toEqual({ name: 'report', runId: ID });
    for (const hash of ['', '#/', '#/runs/x', '#/reports/../x', `#/runs/${ID}/extra`])
      expect(parseRoute(hash)).toEqual({ name: 'home' });
    expect(href({ name: 'report', runId: ID })).toBe(`#/reports/${ID}`);
    expect(parseRoute(href({ name: 'run', runId: ID }))).toEqual({ name: 'run', runId: ID });
  });

  it('treats a hash that is not a route as an anchor on the screen', () => {
    expect(isRoute('#incident-3')).toBe(false);
    expect(isRoute('#/')).toBe(true);
    expect(isRoute('')).toBe(true);
  });

  it('opens on the start screen, with its heading', () => {
    expect(renderToStaticMarkup(<App />)).toContain('Validate a page</h1>');
  });
});

describe('format', () => {
  it.each([
    [450, '450 ms'],
    [4100, '4.1 s'],
    [42_000, '42 s'],
    [125_000, '2 min 5 s'],
    [120_000, '2 min'],
  ])('writes %i ms as %s', (ms, text) => {
    expect(duration(ms)).toBe(text);
  });

  it('writes clocks, ratios and short URLs', () => {
    expect(clock(47_900)).toBe('0:47');
    expect(clock(-5)).toBe('0:00');
    expect(percent(0.876)).toBe('88%');
    expect(percent(null)).toBe('n/a');
    expect(shortUrl('https://shop.example/product/x?y=1')).toBe('shop.example/product/x');
    expect(shortUrl('https://shop.example/')).toBe('shop.example');
    expect(shortUrl('not a url')).toBe('not a url');
  });

  it('names the same eight devices as the engine, in its order', () => {
    expect(DEVICE_ORDER).toEqual(Object.keys(DEVICES));
    for (const [id, device] of Object.entries(DEVICES)) {
      expect(DEVICE_LABEL[id]?.engine.toLowerCase()).toBe(device.engine);
    }
  });
});

describe('the live view', () => {
  it('rebuilds the run from its events: stages, agents, counts and the feed', () => {
    const state = foldAll(report.events);
    const started = report.events.find((e) => e.type === 'run.started');
    expect(state.url).toBe(started?.type === 'run.started' ? started.payload.url : undefined);
    expect(state.profile?.pageType).toBe(report.profile?.pageType);
    expect(state.agents.map((a) => a.agentId).sort()).toEqual(report.agents.map((a) => a.agentId).sort());
    expect(state.agents.every((a) => a.phase === 'done')).toBe(true);
    expect(Object.values(state.stages).every((s) => s === 'done')).toBe(true);
    expect(state.ended).toEqual({ status: 'completed' });
    const checks = report.agents.flatMap((a) => a.checks);
    expect(state.counts.failed).toBe(checks.filter((c) => c.status === 'failed').length);
    expect(state.checks.length).toBe(Math.min(MAX_RECENT_CHECKS, checks.length));
  });

  it('marks the stages that had not ended as stopped when a run fails', () => {
    const started = report.events.filter(
      (e) => e.type === 'run.started' || e.type === 'recon.completed' || e.type === 'plan.created',
    );
    const end = {
      ...report.events.at(-1),
      type: 'run.completed',
      payload: { status: 'cancelled', reason: 'cancelled by the user' },
    } as BusEvent;
    const state = [...started, end].reduce(fold, EMPTY);
    expect(state.stages).toMatchObject({
      intake: 'done',
      recon: 'done',
      plan: 'done',
      specialists: 'failed',
      report: 'failed',
    });
    expect(state.ended).toEqual({ status: 'cancelled', reason: 'cancelled by the user' });
  });

  it('counts failures per agent, and keeps the report stage waiting until every agent is done', () => {
    const state = foldAll(report.events);
    for (const agent of report.agents) {
      const failed = agent.checks.filter((c) => c.status === 'failed').length;
      expect(state.agents.find((a) => a.agentId === agent.agentId)?.failed).toBe(failed);
    }
    const first = report.events.findIndex((e) => e.type === 'agent.result');
    const partway = foldAll(report.events.slice(0, first + 1));
    expect(partway.stages).toMatchObject({ specialists: 'running', report: 'waiting' });
  });

  it('leaves stages that never started as waiting when a run fails early', () => {
    const started = report.events.find((e) => e.type === 'run.started');
    const end = { ...report.events.at(-1), type: 'run.completed', payload: { status: 'failed' } } as BusEvent;
    const state = [started, end].filter((e) => e !== undefined).reduce(fold, EMPTY);
    expect(state.stages).toMatchObject({
      intake: 'failed',
      recon: 'waiting',
      plan: 'waiting',
      report: 'failed',
    });
  });

  it('skips the specialists stage when the plan holds no agent', () => {
    const plan = report.events.find((e) => e.type === 'plan.created');
    if (plan?.type !== 'plan.created') throw new Error('the fixture has a plan');
    const empty = { ...plan, payload: { plan: { ...plan.payload.plan, agents: [] } } } as BusEvent;
    expect(fold(EMPTY, empty).stages.specialists).toBe('done');
  });

  it('ignores events for agents the plan does not hold', () => {
    const step = report.events.find((e) => e.type === 'agent.step');
    expect(step && fold(EMPTY, step)).toEqual(EMPTY);
  });
});

describe('report views', () => {
  const rows = checkRows(report);

  it('lists every check once, failures first, devices folded in', () => {
    const ids = rows.map((r) => r.checkId);
    expect(new Set(ids).size).toBe(ids.length);
    const order = rows.map((r) =>
      ['failed', 'review', 'inconclusive', 'passed', 'not-applicable'].indexOf(r.status),
    );
    expect(order).toEqual([...order].sort((a, b) => a - b));
    expect(rows.some((r) => r.devices.length > 1)).toBe(true);
  });

  it('takes the worst device as the check status', () => {
    expect(worst(['passed', 'failed', 'review'])).toBe('failed');
    expect(worst(['passed', 'inconclusive'])).toBe('inconclusive');
    expect(worst([])).toBe('not-applicable');
  });

  it('names the oracle of each kind', () => {
    expect(oracleOf(undefined)).toEqual({ label: 'Unlisted check' });
    const standard = rows.find((r) => definition(r.checkId)?.oracle.kind === 'standard');
    expect(standard?.oracle.url).toMatch(/^https:\/\//);
    expect(rows.find((r) => definition(r.checkId)?.oracle.kind === 'consistency')?.oracle.label).toBe(
      'Consistency oracle',
    );
  });

  it('groups by characteristic with counts that add up', () => {
    const groups = byCharacteristic(rows);
    expect(groups.reduce((n, g) => n + g.rows.length, 0)).toBe(rows.length);
    for (const g of groups) expect(Object.values(g.counts).reduce((a, b) => a + b, 0)).toBe(g.rows.length);
  });

  it('builds the device matrix in the engine order, with a cell per device', () => {
    const matrix = deviceMatrix(rows);
    expect(matrix.devices).toEqual(DEVICE_ORDER.filter((d) => matrix.devices.includes(d)));
    for (const row of matrix.rows) expect(row.cells).toHaveLength(matrix.devices.length);
  });

  it('gives each incident its root finding', () => {
    const views = incidentViews(report);
    expect(views).toHaveLength(report.incidents.length);
    for (const v of views) expect(v.root?.id).toBe(v.incident.findingIds[0]);
  });
});

/** A check result with only what the views read; the rest of the schema does not matter here. */
function result(checkId: string, status: CheckStatus, extra: Record<string, unknown> = {}) {
  return { checkId, agentId: 'responsive', status, measurements: [], findingIds: [], ...extra };
}

function reportOf(checks: ReturnType<typeof result>[], findings: { id: string; title: string }[] = []) {
  return {
    agents: [{ agentId: 'responsive', checks, findings }],
    incidents: [],
    events: [],
  } as unknown as Report;
}

describe('report views, edge cases', () => {
  it('breaks a tie between failures by check id, and orders devices as the engine does', () => {
    const rows = checkRows(
      reportOf([
        result('responsive.zzz', 'failed', { reason: 'z broke' }),
        result('responsive.aaa', 'passed', { device: 'desktop-24', reason: 'fits' }),
        result('responsive.aaa', 'failed', { device: 'iphone-17', reason: 'overflows by 40 px' }),
      ]),
    );
    expect(rows.map((r) => r.checkId)).toEqual(['responsive.aaa', 'responsive.zzz']);
    // The engine's order lists phones before desktops.
    expect(rows[0]?.devices.map((d) => d.id)).toEqual(['iphone-17', 'desktop-24']);
    expect(rows[0]?.measured).toBe('overflows by 40 px');
  });

  it('says what was measured from the reason, else the findings, else the first measurement', () => {
    const rows = checkRows(
      reportOf(
        [
          result('a.reason', 'failed', { reason: 'the reason', findingIds: ['f1'] }),
          result('b.finding', 'failed', { findingIds: ['f1'] }),
          result('c.measure', 'failed', { measurements: [{ name: 'LCP', value: 4.2, unit: 's' }] }),
        ],
        [{ id: 'f1', title: 'Finding one' }],
      ),
    );
    expect(rows.map((r) => r.measured)).toEqual(['the reason', 'Finding one', 'LCP: 4.2 s']);
  });

  it('puts a check that ran on one device outside the device matrix', () => {
    const rows = checkRows(
      reportOf([
        result('one.device', 'passed', { device: 'desktop-24' }),
        result('two.devices', 'passed', { device: 'desktop-24' }),
        result('two.devices', 'failed', { device: 'iphone-17' }),
      ]),
    );
    expect(deviceMatrix(rows).rows.map((r) => r.checkId)).toEqual(['two.devices']);
  });

  it('lists the characteristic with the most failures first', () => {
    const groups = byCharacteristic(checkRows(report));
    const failed = groups.map((g) => g.counts.failed);
    expect(failed).toEqual([...failed].sort((a, b) => b - a));
    expect(failed[0]).toBeGreaterThan(failed.at(-1) ?? 0);
  });

  it('points every cited ID at an element the page has', () => {
    const anchor = anchorsOf(report);
    const incident = report.incidents[0];
    const finding = incident?.findingIds.at(-1);
    expect(incident && anchor(incident.id)).toBe(incident?.id);
    expect(finding && anchor(finding)).toBe(incident?.id);
    const check = report.agents[0]?.checks[0]?.checkId ?? '';
    expect(anchor(check)).toBe(check);
    expect(anchor('no-such-id')).toBeUndefined();
  });

  it('marks a heuristic as one, with its source', () => {
    const heuristic = CHECKS.find((c) => c.oracle.kind === 'heuristic' && c.oracle.reference);
    expect(oracleOf(heuristic).label).toMatch(/^Heuristic: \S/);
  });
});

describe('how the grade is computed (ADR-0037)', () => {
  const verdict = report.verdict;
  if (!verdict) throw new Error('the fixture has a verdict');

  it('lays the bands end to end from 0 to 100, F first', () => {
    const all = bands();
    expect(all.map((b) => b.grade)).toEqual(['F', 'D', 'C', 'B', 'A']);
    expect(all[0]?.from).toBe(0);
    expect(all.at(-1)?.to).toBe(100);
    for (const [i, b] of all.entries()) if (i > 0) expect(b.from).toBe((all[i - 1]?.to ?? 0) + 1);
  });

  it("adds the areas' parts up to the grade's score", () => {
    const { rows, counted } = contributions(verdict);
    const sum = rows.reduce((n, r) => n + (r.points ?? 0), 0);
    expect(Math.round(sum)).toBe(verdict.score);
    expect(rows.filter((r) => r.share !== null).reduce((n, r) => n + (r.share ?? 0), 0)).toBeCloseTo(100);
    expect(counted).toBe(verdict.areas.filter((a) => a.score !== null).reduce((n, a) => n + a.weight, 0));
  });

  it('leaves an area without a score out, its weight shared by the others', () => {
    const partial = {
      ...verdict,
      areas: verdict.areas.map((a) => (a.area === 'console' ? { ...a, score: null } : a)),
    };
    const { rows, counted, total } = contributions(partial);
    expect(rows.find((r) => r.area === 'console')).toMatchObject({ share: null, points: null });
    expect(rows.reduce((n, r) => n + (r.share ?? 0), 0)).toBeCloseTo(100);
    expect(counted).toBe(total - (verdict.areas.find((a) => a.area === 'console')?.weight ?? 0));
  });

  it("explains each area's score: 100 less its failed checks, with what it tested and against what", () => {
    const views = areaViews(report);
    expect(views.map((v) => v.area)).toEqual(verdict.areas.map((a) => a.area));
    for (const v of views) {
      if (v.score === null || v.area === 'performance') continue;
      expect(Math.max(0, Math.round(100 - v.lost))).toBe(v.score);
      expect(Object.values(v.checks).reduce((a, b) => a + b, 0)).toBeGreaterThan(0);
      expect(v.oracles.length).toBeGreaterThan(0);
      for (const d of v.deductions) {
        expect(d.title).toBe(definition(d.checkId)?.verifies ?? d.checkId);
        expect(d.anchor && markupOf(report)).toContain(`id="${d.anchor}"`);
      }
    }
    expect(views.find((v) => v.area === 'performance')?.lighthouse).toBeDefined();
  });

  it('says where a check that failed in one area took its points, when the cause is rooted in another', () => {
    // The fixture's broken image and the request that failed for it are one incident, rooted in network.
    const visual = areaViews(report).find((v) => v.area === 'visual');
    expect(visual?.checks.failed).toBeGreaterThan(0);
    expect(visual?.deductions).toEqual([]);
    expect(visual?.elsewhere).toEqual([
      expect.objectContaining({ checkId: 'visual.images-load', area: 'Network' }) as unknown,
    ]);
    expect(markupOf(report)).toContain('counted once under Network');
  });

  it('counts a check once over its devices, failed anywhere first, and never sends an area to itself', () => {
    const check = (status: CheckStatus, device: string) => ({
      checkId: 'visual.images-load',
      agentId: 'visual' as const,
      status,
      device,
      measurements: [],
      findingIds: [],
      fingerprint: '0123456789abcdef',
    });
    const info = { ...verdict.areas[0], area: 'visual' as const, score: 100, deductions: [], reviewIds: [] };
    const synthetic = {
      ...report,
      agents: report.agents.map((a) =>
        a.agentId === 'visual'
          ? {
              ...a,
              checks: [check('passed', 'desktop-24'), check('failed', 'iphone-17')],
              findings: [{ ...a.findings[0], id: 'visual.images-load#9', checkId: 'visual.images-load' }],
            }
          : a,
      ),
      incidents: [
        { id: 'incident-99', severity: 'info', findingIds: ['visual.images-load#9'], agents: ['visual'] },
      ],
      verdict: { ...verdict, areas: [{ ...info, incidentIds: ['incident-99'] }] },
    } as unknown as Report;
    const [visual] = areaViews(synthetic);
    expect(visual?.checks).toMatchObject({ failed: 1, passed: 0 });
    expect(visual?.elsewhere).toEqual([]);
  });

  it('shows the scale, the parts and each ledger on the page', () => {
    const markup = markupOf(report);
    expect(markup).toContain('How the grade is computed');
    expect(markup).toContain('data-testid="grade-scale"');
    expect(markup).toContain('data-testid="contributions"');
    expect(markup.indexOf('How the grade is computed')).toBeLessThan(markup.indexOf('Checkpoints'));
  });
});

const markupOf = (r: Report) => renderToStaticMarkup(<ReportView report={r} />);

describe('the report page and its HTML export', () => {
  const markup = renderToStaticMarkup(<ReportView report={report} deletesAt="2027-01-16T10:00:00.000Z" />);

  it('shows the verdict first, then the evidence, then the limits and the privacy section', () => {
    const at = (text: string) => markup.indexOf(text);
    expect(at(`Grade ${report.verdict?.grade}`)).toBeGreaterThan(-1);
    expect(at('Fix first')).toBeLessThan(at('Checkpoints'));
    expect(at('Checkpoints')).toBeLessThan(at('Incidents'));
    expect(at('Incidents')).toBeLessThan(at('What could not be checked'));
    expect(at('Privacy')).toBeGreaterThan(at('Timeline'));
    expect(markup).toContain('This report is deleted on');
  });

  it('offers Claude only when the server allows it (ADR-0040)', () => {
    expect(renderToStaticMarkup(<App />)).not.toContain('Explain the findings with Claude');
    const form = renderToStaticMarkup(<App allowClaude />);
    expect(form).toContain('Explain the findings with Claude');
    expect(form).not.toContain('checked=""');
  });

  it('warns before the grade when too much was inconclusive, and only then', () => {
    expect(markup).not.toContain('low-coverage');
    const { verdict } = report;
    if (!verdict) throw new Error('the fixture has a verdict');
    const coverage = { numerator: 72, denominator: 110, value: 0.655 };
    const thin = markupOf({ ...report, verdict: { ...verdict, coverage } });
    expect(thin).toContain('38 of 110 check results are inconclusive');
    expect(thin.indexOf('low-coverage')).toBeLessThan(thin.indexOf('data-testid="grade"'));
    const none = markupOf({ ...report, verdict: { ...verdict, coverage, grade: null, score: null } });
    expect(none).toContain('Too little was checked');
  });

  it('links every fix to an incident on the page', () => {
    for (const fix of report.verdict?.topFixes ?? []) {
      expect(markup).toContain(`href="#${fix.incidentId}"`);
      expect(markup).toContain(`id="${fix.incidentId}"`);
    }
  });

  it('writes a file that loads nothing from anywhere and carries its styles', () => {
    const html = reportHtml(report, 'body{color:red}</style><script>x</script>');
    expect(html.startsWith('<!doctype html>')).toBe(true);
    expect(html).toContain(`content="default-src 'none'; style-src 'unsafe-inline'; img-src data:"`);
    expect(html).toContain('<style>body{color:red}<\\/style><script>x</script></style>');
    expect(html.split('</style>')).toHaveLength(2);
    // Links to standards stay clickable; nothing is loaded, so no element has a source.
    expect(html).not.toMatch(/\ssrc=/);
  });

  it('escapes what it writes into the head', () => {
    expect(escapeHtml('<a href="x">&</a>')).toBe('&lt;a href=&quot;x&quot;&gt;&amp;&lt;/a&gt;');
  });
});

describe('the ownership token', () => {
  it('is 32 hexadecimal characters, and says where to publish it', () => {
    expect(newToken((n) => new Uint8Array(n).fill(171))).toBe('ab'.repeat(16));
    expect(newToken()).toMatch(/^[0-9a-f]{32}$/);
    expect(proofLocation('shop.example/p', 'ab')).toBe('https://shop.example/agentic-site-validator-ab.txt');
    expect(proofLocation('http://127.0.0.1:8080/x', 'ab')).toBe(
      'http://127.0.0.1:8080/agentic-site-validator-ab.txt',
    );
    expect(proofLocation('http://[bad', 'ab')).toBeUndefined();
  });
});
