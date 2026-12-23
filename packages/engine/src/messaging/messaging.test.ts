import { describe, expect, it } from 'vitest';
import { manualClock } from '../core/clock.ts';
import { EvidenceBoard } from './evidence-board.ts';
import { EventBus } from './event-bus.ts';

const options = { allowLocal: false, claude: false };

describe('EventBus', () => {
  it('numbers, timestamps and logs every message in order', () => {
    const clock = manualClock();
    const bus = new EventBus('run-1', { clock });
    bus.publish('run.started', 'lead', { url: 'https://example.com/', options });
    clock.advance(250);
    bus.publish('run.completed', 'lead', { status: 'completed' });
    expect(bus.log.map(({ seq, at, type, runId }) => ({ seq, at, type, runId }))).toEqual([
      { seq: 0, at: '2026-12-13T10:00:00.000Z', type: 'run.started', runId: 'run-1' },
      { seq: 1, at: '2026-12-13T10:00:00.250Z', type: 'run.completed', runId: 'run-1' },
    ]);
  });

  it('redacts personal data before logging, and counts it', () => {
    const bus = new EventBus('run-1');
    const event = bus.publish('run.completed', 'lead', {
      status: 'failed',
      reason: 'login wall for ana@example.com at https://x.example/?token=abc',
    });
    expect(event.payload).toEqual({
      status: 'failed',
      reason: 'login wall for [REDACTED:email] at https://x.example/?token=[REDACTED:url-param]',
    });
    expect(JSON.stringify(bus.log)).not.toContain('ana@example.com');
    expect(bus.redactor.summary()).toEqual({ email: 1, 'url-param': 1 });
  });

  it('rejects a payload that does not match the schema of its type', () => {
    const bus = new EventBus('run-1');
    expect(() => bus.publish('run.completed', 'lead', { status: 'done' } as never)).toThrow();
    expect(bus.log).toHaveLength(0);
  });

  it('cuts a text the masks made longer than its limit, instead of refusing the message', () => {
    const bus = new EventBus('run-1');
    const title = `Text sent without compression: https://x.example/${'a'.repeat(58)}?token=a&b=1`;
    expect(title.length).toBeLessThanOrEqual(120);
    const finding = {
      id: 'network.text-compression#1',
      agentId: 'network' as const,
      severity: 'minor' as const,
      confidence: 'confirmed' as const,
      title,
      description: 'd',
      evidence: [{ kind: 'note' as const, text: 'n' }],
      recommendation: 'r',
      references: [],
    };
    const { result } = bus.publish('agent.result', 'network', {
      result: {
        agentId: 'network',
        status: 'issues',
        startedAt: '2026-12-13T10:00:00.000Z',
        durationMs: 1,
        attempts: 1,
        steps: [],
        findings: [finding],
        metrics: {},
        coverage: { scenariosRun: [], scenariosSkipped: [], capsReached: [] },
        checks: [],
      },
    }).payload;
    expect(result.findings[0]?.title).toMatch(/^Text sent without compression: .*…$/);
    expect(result.findings[0]?.title.length).toBeLessThanOrEqual(120);
    expect(result.findings[0]?.title).not.toContain('token=a');
  });

  it('notifies listeners, keeps going when one throws, and lets them unsubscribe', () => {
    const errors: unknown[] = [];
    const bus = new EventBus('run-1', { onListenerError: (e) => errors.push(e) });
    const seen: number[] = [];
    bus.subscribe(() => {
      throw new Error('UI disconnected');
    });
    const stop = bus.subscribe((e) => seen.push(e.seq));
    bus.publish('run.completed', 'lead', { status: 'completed' });
    stop();
    bus.publish('run.completed', 'lead', { status: 'completed' });
    expect(seen).toEqual([0]);
    expect(errors).toHaveLength(2); // the failing listener is still subscribed for the second event
    expect(bus.log).toHaveLength(2);
  });

  it('stops logging a sender’s steps and observations past its limit, keeps every other event, and counts the rest', () => {
    const bus = new EventBus('run-1', { maxDetailEvents: 2 });
    const heard: string[] = [];
    bus.subscribe((e) => heard.push(`${String(e.seq)} ${e.sender} ${e.type}`));
    const step = (name: string) => ({
      name,
      status: 'passed' as const,
      attempt: 1,
      startedAt: '2026-12-13T10:00:00.000Z',
      durationMs: 1,
    });
    bus.publish('run.started', 'lead', { url: 'https://example.com/', options });
    for (const name of ['a', 'b', 'c'])
      bus.publish('agent.step', 'dom', { agentId: 'dom', step: step(name) });
    bus.publish('agent.step', 'visual', { agentId: 'visual', step: step('a') });
    const board = new EvidenceBoard(bus);
    board.publish('dom', 'console.error', { text: 'x' });
    bus.publish('run.completed', 'lead', { status: 'completed' });

    expect(bus.log.map((e) => `${String(e.seq)} ${e.sender} ${e.type}`)).toEqual([
      '0 lead run.started',
      '1 dom agent.step',
      '2 dom agent.step',
      '4 visual agent.step',
      '6 lead run.completed',
    ]);
    expect(bus.dropped).toBe(2);
    expect(heard).toHaveLength(7);
    expect(board.read('console.error')).toHaveLength(1); // the board keeps what the log left out
  });

  it('freezes logged events, so history cannot be rewritten', () => {
    const bus = new EventBus('run-1');
    const event = bus.publish('run.completed', 'lead', { status: 'completed' });
    expect(() => {
      (event as { seq: number }).seq = 99;
    }).toThrow(TypeError);
  });
});

describe('EvidenceBoard', () => {
  const setup = () => {
    const bus = new EventBus('run-1');
    return { bus, board: new EvidenceBoard(bus) };
  };

  it('stores observations from any agent and reads them by type or prefix', () => {
    const { board } = setup();
    board.publish('network', 'network.request.failed', { url: 'https://cdn.example/hero.png', status: 404 });
    board.publish('console', 'console.error', { text: 'Uncaught TypeError' });
    board.publish('network', 'network.request.slow', { url: 'https://api.example/items' });

    expect(board.read()).toHaveLength(3);
    expect(board.read('console.error').map((o) => o.source)).toEqual(['console']);
    expect(board.read('network.').map((o) => o.type)).toEqual([
      'network.request.failed',
      'network.request.slow',
    ]);
  });

  it('redacts observation data and logs it on the bus', () => {
    const { bus, board } = setup();
    const stored = board.publish('network', 'network.request.failed', {
      url: 'https://api.example/users?email=ana@example.com',
    });
    expect(stored.data).toEqual({ url: 'https://api.example/users?email=[REDACTED:url-param]' });
    expect(bus.log.map((e) => e.type)).toEqual(['board.observation']);
  });

  it('is append-only: readers cannot change what others see', () => {
    const { board } = setup();
    board.publish('dom', 'dom.inventory', { images: 3 });
    const copy = board.read() as unknown[];
    copy.length = 0;
    expect(board.read()).toHaveLength(1);
    const ofType = board.read('dom.inventory') as unknown[];
    ofType.length = 0;
    expect(board.read('dom.inventory')).toHaveLength(1);
    expect(() => {
      (board.read()[0]?.data as { images: number }).images = 0;
    }).toThrow(TypeError);
  });

  it('rejects an observation type that is not dotted', () => {
    const { board } = setup();
    expect(() => board.publish('dom', 'Images', {})).toThrow();
  });
});
