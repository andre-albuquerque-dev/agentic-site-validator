import { describe, expect, it } from 'vitest';
import { consolidate } from '../report/incidents.ts';
import type {
  AgentResult,
  CheckResult,
  CheckStatus,
  Confidence,
  Finding,
  Severity,
  SpecialistId,
} from '../schemas/contract.ts';
import { JudgeVerdict } from '../schemas/report.ts';
import { bandOf, gradeOf, judgeIncidents, scoreAreas, topFixes } from './score.ts';
import { judgeRun, STANDING_LIMITS } from './verdict.ts';

const finding = (
  id: string,
  agentId: SpecialistId,
  severity: Severity,
  confidence: Confidence,
  selector = id,
): Finding => ({
  id,
  agentId,
  severity,
  confidence,
  title: `Defect ${id}`,
  description: 'd',
  evidence: [{ kind: 'selector', selector }],
  recommendation: 'r',
  references: [],
  devices: ['desktop-24'],
});

const result = (
  agentId: SpecialistId,
  findings: Finding[] = [],
  extra: Partial<AgentResult> = {},
): AgentResult => ({
  agentId,
  status: findings.length > 0 ? 'issues' : 'passed',
  findings,
  metrics: {},
  coverage: { scenariosRun: [], scenariosSkipped: [], capsReached: [] },
  startedAt: '2026-12-17T00:00:00.000Z',
  durationMs: 1,
  attempts: 1,
  steps: [],
  checks: [],
  ...extra,
});

const lab = (mobile: number, desktop: number) =>
  result('performance', [], {
    metrics: { 'performance.mobile.score': mobile, 'performance.desktop.score': desktop },
  });

/** Every area covered: DOM loses a confirmed major (15) and a possible minor (1.5). */
const clean = (): AgentResult[] => [
  result('visual'),
  result('responsive'),
  result('dom', [
    finding('dom.a#1', 'dom', 'major', 'confirmed'),
    finding('dom.b#1', 'dom', 'minor', 'possible'),
  ]),
  result('console'),
  result('network'),
  lab(80, 96),
];

const verdictOf = (agents: AgentResult[]) => {
  const verdict = judgeRun(agents, consolidate(agents.flatMap((a) => a.findings)));
  if (!verdict) throw new Error('no verdict');
  return JudgeVerdict.parse(verdict);
};

describe('the rubric (site-rating-rubric)', () => {
  it('scores each area from its incidents, and performance from Lighthouse', () => {
    const verdict = verdictOf(clean());
    expect(Object.fromEntries(verdict.areas.map((a) => [a.area, a.score]))).toEqual({
      visual: 100,
      responsive: 100,
      dom: 84,
      console: 100,
      network: 100,
      performance: 88,
    });
    // (100·20 + 100·20 + 84·15 + 100·10 + 100·15 + 88·20) / 100 = 95.2
    expect(verdict).toMatchObject({ score: 95, grade: 'A', gradeNote: '' });
  });

  it('gives the same verdict to the same results', () => {
    expect(verdictOf(clean())).toEqual(verdictOf(clean()));
  });

  it('counts a defect several agents saw once, in the area of its root cause', () => {
    const agents = [
      result('visual', [finding('visual.x#1', 'visual', 'minor', 'confirmed', 'img.hero')]),
      result('responsive'),
      result('dom', [finding('dom.x#1', 'dom', 'major', 'likely', 'img.hero')]),
      result('console'),
      result('network'),
      lab(100, 100),
    ];
    const verdict = verdictOf(agents);
    const areas = Object.fromEntries(verdict.areas.map((a) => [a.area, a]));
    // One incident, rooted in the DOM finding (more severe): major, confirmed by the visual finding = 15.
    expect(areas.dom).toMatchObject({ score: 85, incidentIds: ['incident-1'] });
    expect(areas.visual).toMatchObject({ score: 100, incidentIds: [] });
  });

  it('takes the best confidence of an incident, and subtracts nothing for performance findings', () => {
    const findings = [
      finding('perf.lcp#1', 'performance', 'major', 'confirmed'),
      finding('dom.c#1', 'dom', 'critical', 'possible', 'x'),
      finding('dom.c#2', 'dom', 'minor', 'confirmed', 'x'),
    ];
    const judged = judgeIncidents(consolidate(findings), findings);
    expect(judged.map((j) => [j.area, j.confidence])).toEqual([
      ['performance', 'confirmed'],
      ['dom', 'confirmed'],
    ]);
    const areas = scoreAreas([lab(70, 70), result('dom', findings.slice(1))], judged);
    expect(areas.find((a) => a.area === 'performance')).toMatchObject({
      score: 70,
      incidentIds: ['incident-1'],
    });
    // A critical incident confirmed by one of its findings: 40.
    expect(areas.find((a) => a.area === 'dom')?.score).toBe(60);
  });

  it('caps the grade at C for one confirmed critical incident, and at D for two', () => {
    const one = [
      ...clean().filter((a) => a.agentId !== 'console'),
      result('console', [finding('console.x#1', 'console', 'critical', 'confirmed')]),
    ];
    expect(verdictOf(one)).toMatchObject({
      grade: 'C',
      gradeNote: 'capped at C by 1 confirmed critical incidents',
    });
    const two = [
      ...clean().filter((a) => a.agentId !== 'console'),
      result('console', [
        finding('console.x#1', 'console', 'critical', 'confirmed'),
        finding('console.y#1', 'console', 'critical', 'confirmed'),
      ]),
    ];
    expect(verdictOf(two).grade).toBe('D');
    // A critical that is only possible does not cap.
    const possible = [
      ...clean().filter((a) => a.agentId !== 'console'),
      result('console', [finding('console.x#1', 'console', 'critical', 'possible')]),
    ];
    expect(verdictOf(possible).grade).toBe('A');
  });

  it('leaves out an area without coverage, and gives no grade when they hold over half the weight', () => {
    const partial = clean().map((a) =>
      a.agentId === 'visual'
        ? { ...a, status: 'inconclusive' as const, reason: 'the page never settled' }
        : a,
    );
    const verdict = verdictOf(partial);
    expect(verdict.areas.find((a) => a.area === 'visual')).toMatchObject({
      score: null,
      reason: 'the visual agent ended inconclusive: the page never settled',
    });
    expect(verdict.grade).toBe('A');
    expect(verdict.limits[0]).toBe(
      'Visual has no score: the visual agent ended inconclusive: the page never settled.',
    );

    const thin = [result('dom'), result('console')];
    expect(verdictOf(thin)).toMatchObject({
      score: null,
      grade: null,
      gradeNote:
        'no grade: coverage was insufficient, the areas without a score (visual, responsive, network, performance) hold 75 of 100 of the weight',
    });
  });

  it('gives performance no score without a Lighthouse score', () => {
    const areas = scoreAreas([result('performance')], []);
    expect(areas.find((a) => a.area === 'performance')).toMatchObject({
      score: null,
      reason: 'no Lighthouse score was measured',
    });
  });

  it.each([
    [90, 'A'],
    [89, 'B'],
    [80, 'B'],
    [70, 'C'],
    [60, 'D'],
    [59, 'F'],
    [0, 'F'],
  ] as const)('puts %d in band %s', (score, grade) => {
    expect(bandOf(score)).toBe(grade);
  });

  it('floors an area at 0', () => {
    const many = Array.from({ length: 4 }, (_, i) =>
      finding(`c${String(i)}#1`, 'console', 'critical', 'confirmed'),
    );
    expect(verdictOf([result('console', many)]).areas.find((a) => a.area === 'console')?.score).toBe(0);
  });

  it('still grades when the areas without coverage hold exactly half the weight', () => {
    // Performance, visual and console missing: 20 + 20 + 10 = 50 of 100.
    const half = [result('responsive'), result('dom'), result('network')];
    expect(verdictOf(half)).toMatchObject({ score: 100, grade: 'A' });
  });

  it('roots an incident in its most confident finding when the severities tie', () => {
    const findings = [
      finding('dom.t#1', 'dom', 'major', 'possible', 'same'),
      finding('visual.t#1', 'visual', 'major', 'confirmed', 'same'),
    ];
    expect(judgeIncidents(consolidate(findings), findings).map((j) => j.area)).toEqual(['visual']);
  });

  it('gives no grade when nothing was scored', () => {
    expect(gradeOf([], []).grade).toBeNull();
  });
});

/** A finding its check reported, with the check's result on one device. */
const checked = (id: string, checkId: string, severity: Severity, confidence: Confidence, selector = id) => ({
  ...finding(id, 'dom', severity, confidence, selector),
  checkId,
});
const run = (
  checkId: string,
  status: CheckStatus,
  findingIds: string[],
  device = 'desktop-24',
): CheckResult => ({
  checkId,
  agentId: 'dom',
  status,
  device,
  measurements: [],
  findingIds,
  fingerprint: '0123456789abcdef',
});
const domWith = (findings: Finding[], checks: CheckResult[]): AgentResult[] => [
  ...clean().filter((a) => a.agentId !== 'dom'),
  result('dom', findings, { checks }),
];

describe('low coverage (ADR-0040)', () => {
  /** A clean run whose DOM agent reports this many results of each kind, one per check and device. */
  const covering = (concluded: number, inconclusive: number, findings: Finding[] = []) =>
    domWith(findings, [
      ...Array.from({ length: concluded }, () => run('dom.x', 'passed', [])),
      ...Array.from({ length: inconclusive }, () => run('dom.x', 'inconclusive', [], 'iphone-17')),
      run('dom.y', 'not-applicable', []),
    ]);

  it('caps the grade at B and says so when over a fifth of the results are inconclusive', () => {
    // The run that got an A: WebKit could not open the page, and 38 results were lost on three devices.
    const verdict = verdictOf(covering(72, 38));
    expect(verdict).toMatchObject({
      grade: 'B',
      gradeNote: 'capped at B because 38 of 110 check results are inconclusive',
      coverage: { numerator: 72, denominator: 110 },
    });
    expect(verdict.score).toBeGreaterThanOrEqual(90);
    expect(verdict.sentences[0]?.text).toContain('capped at B because 38 of 110');
    expect(verdict.limits[0]).toMatch(/^38 of 110 check results are inconclusive/);
  });

  it('leaves the grade alone at exactly the threshold, and caps nothing already lower', () => {
    expect(verdictOf(covering(80, 20))).toMatchObject({ grade: 'A', gradeNote: '' });
    const poor = covering(70, 30).map((a) =>
      a.agentId === 'performance'
        ? lab(10, 10)
        : a.agentId === 'visual'
          ? { ...a, status: 'inconclusive' as const }
          : a,
    );
    expect(verdictOf(poor)).toMatchObject({ grade: 'C', gradeNote: '' });
  });

  it('gives no grade when under half of the results concluded', () => {
    expect(verdictOf(covering(50, 50)).grade).toBe('B');
    expect(verdictOf(covering(49, 51))).toMatchObject({
      score: null,
      grade: null,
      gradeNote: 'no grade: coverage was insufficient, 51 of 100 check results are inconclusive',
    });
  });

  it('keeps the lower cap when a critical incident caps the grade too', () => {
    const critical = finding('dom.c#1', 'dom', 'critical', 'confirmed');
    expect(verdictOf(covering(70, 30, [critical]))).toMatchObject({
      grade: 'C',
      gradeNote: 'capped at C by 1 confirmed critical incidents',
    });
  });
});

describe('the rubric per check (ADR-0037)', () => {
  it('subtracts a failed check once, from its worst incident, and counts where it shows', () => {
    const findings = [
      checked('dom.unique-ids#1', 'dom.unique-ids', 'minor', 'confirmed', 'a'),
      checked('dom.unique-ids#2', 'dom.unique-ids', 'minor', 'possible', 'b'),
      checked('dom.unique-ids#3', 'dom.unique-ids', 'minor', 'confirmed', 'c'),
    ];
    const verdict = verdictOf(
      domWith(findings, [
        run(
          'dom.unique-ids',
          'failed',
          findings.map((f) => f.id),
        ),
      ]),
    );
    const dom = verdict.areas.find((a) => a.area === 'dom');
    expect(dom).toMatchObject({
      score: 95,
      reason: '1 failed check subtracts 5',
      deductions: [
        {
          checkId: 'dom.unique-ids',
          severity: 'minor',
          confidence: 'confirmed',
          points: 5,
          incidentIds: ['incident-1', 'incident-2', 'incident-3'],
          occurrences: 3,
        },
      ],
      reviewIds: [],
    });
  });

  it('takes no points for a check sent to review, lists it, and ranks it after the failed ones', () => {
    const findings = [
      checked('dom.heading-outline#1', 'dom.heading-outline', 'major', 'confirmed', 'h'),
      checked('dom.unique-ids#1', 'dom.unique-ids', 'minor', 'confirmed', 'u'),
    ];
    const verdict = verdictOf(
      domWith(findings, [
        run('dom.heading-outline', 'review', ['dom.heading-outline#1']),
        run('dom.unique-ids', 'failed', ['dom.unique-ids#1']),
      ]),
    );
    const dom = verdict.areas.find((a) => a.area === 'dom');
    expect(dom).toMatchObject({ score: 95, reviewIds: ['incident-1'] });
    expect(dom?.deductions.map((d) => d.checkId)).toEqual(['dom.unique-ids']);
    expect(verdict.topFixes.map((f) => [f.findingIds[0], f.review])).toEqual([
      ['dom.unique-ids#1', undefined],
      ['dom.heading-outline#1', true],
    ]);
    expect(verdict.sentences.find((t) => t.text.startsWith('Fix 2'))?.text).toContain(', for review)');
  });

  it('subtracts a check that failed on one device and went to review on another', () => {
    const findings = [checked('dom.unique-ids#1', 'dom.unique-ids', 'minor', 'confirmed')];
    const verdict = verdictOf(
      domWith(findings, [
        run('dom.unique-ids', 'review', [], 'iphone-17'),
        run('dom.unique-ids', 'failed', ['dom.unique-ids#1']),
      ]),
    );
    expect(verdict.areas.find((a) => a.area === 'dom')?.score).toBe(95);
  });

  it('counts every finding of an incident as a place, and takes nothing for a check whose findings are info', () => {
    const findings = [
      checked('dom.unique-ids#1', 'dom.unique-ids', 'minor', 'confirmed', 'same'),
      checked('dom.unique-ids#2', 'dom.unique-ids', 'minor', 'confirmed', 'same'),
      checked('dom.landmarks#1', 'dom.landmarks', 'info', 'confirmed', 'other'),
    ];
    const verdict = verdictOf(
      domWith(findings, [
        run('dom.unique-ids', 'failed', ['dom.unique-ids#1', 'dom.unique-ids#2']),
        run('dom.landmarks', 'failed', ['dom.landmarks#1']),
      ]),
    );
    expect(verdict.areas.find((a) => a.area === 'dom')?.deductions).toEqual([
      expect.objectContaining({ checkId: 'dom.unique-ids', incidentIds: ['incident-1'], occurrences: 2 }),
    ]);
  });

  it('lists no info incident for review', () => {
    const findings = [
      checked('dom.heading-outline#1', 'dom.heading-outline', 'info', 'confirmed', 'h'),
      checked('dom.heading-outline#2', 'dom.heading-outline', 'minor', 'confirmed', 'i'),
    ];
    const verdict = verdictOf(
      domWith(findings, [
        run(
          'dom.heading-outline',
          'review',
          findings.map((f) => f.id),
        ),
      ]),
    );
    expect(verdict.areas.find((a) => a.area === 'dom')?.reviewIds).toEqual(['incident-2']);
  });

  it('does not cap the grade for a critical incident of a check sent to review', () => {
    const findings = [checked('dom.heading-outline#1', 'dom.heading-outline', 'critical', 'confirmed')];
    const verdict = verdictOf(
      domWith(findings, [run('dom.heading-outline', 'review', ['dom.heading-outline#1'])]),
    );
    expect(verdict).toMatchObject({ grade: 'A', gradeNote: '' });
  });
});

describe('the verdict', () => {
  it('ranks the fixes by severity, confidence and reach, at most five, without info', () => {
    const findings = [
      finding('a#1', 'dom', 'minor', 'confirmed'),
      finding('b#1', 'dom', 'major', 'possible'),
      finding('c#1', 'dom', 'major', 'confirmed'),
      finding('d#1', 'dom', 'info', 'confirmed'),
      finding('e#1', 'dom', 'minor', 'likely'),
      finding('f#1', 'dom', 'minor', 'possible'),
      finding('g#1', 'dom', 'minor', 'possible'),
    ];
    const fixes = topFixes(judgeIncidents(consolidate(findings), findings));
    expect(fixes.map((f) => f.findingIds[0])).toEqual(['c#1', 'b#1', 'a#1', 'e#1', 'f#1']);
  });

  it('lists no fix for an incident that is only info, and puts the wider incident first on a tie', () => {
    const info = [finding('i#1', 'dom', 'info', 'confirmed')];
    expect(topFixes(judgeIncidents(consolidate(info), info))).toEqual([]);
    const tie = [
      finding('one#1', 'dom', 'minor', 'confirmed', 'a'),
      finding('two#1', 'dom', 'minor', 'confirmed', 'b'),
      finding('two#2', 'dom', 'minor', 'confirmed', 'b'),
    ];
    expect(topFixes(judgeIncidents(consolidate(tie), tie)).map((f) => f.findingIds)).toEqual([
      ['two#1', 'two#2'],
      ['one#1'],
    ]);
  });

  it('writes the grade first, then the areas, the fixes and the limits, each defect sentence citing IDs', () => {
    const verdict = verdictOf(clean());
    expect(verdict.writtenBy).toBe('code');
    expect(verdict.sentences[0]).toEqual({
      text: 'Grade A, 95 of 100: the score comes from 2 incidents to fix, led by incident-1, incident-2.',
      cites: ['incident-1', 'incident-2'],
    });
    expect(verdict.sentences[1]).toEqual({
      text: 'DOM scores 84: incident-1, incident-2.',
      cites: ['incident-1', 'incident-2'],
    });
    expect(verdict.sentences[2]).toEqual({
      text: 'Fix 1: Defect dom.a#1 (major, confirmed).',
      cites: ['incident-1', 'dom.a#1'],
    });
    expect(verdict.limits).toEqual([...STANDING_LIMITS]);
  });

  it('says why there is no grade, and that a page without defects has none to fix', () => {
    expect(verdictOf([result('dom')]).sentences[0]?.text).toMatch(/^No grade: coverage was insufficient/);
    const none = [
      result('visual'),
      result('responsive'),
      result('dom'),
      result('console'),
      result('network'),
      lab(95, 95),
    ];
    expect(verdictOf(none).sentences[0]).toEqual({
      text: 'Grade A, 99 of 100: no check found a defect.',
      cites: [],
    });
  });

  it('gives no verdict when no agent ran', () => {
    expect(judgeRun([], [])).toBeNull();
  });
});
