/**
 * The findings the explanation evaluation explains (ADR-0032): four
 * specialists, without Claude, on the fixture site's defect pages, so every
 * model explains the same real findings. Test support, left out of the built
 * engine.
 */
import { BrowserPool } from '../browser/browser-pool.ts';
import type { SpecialistAgent } from '../orchestrator/agent-runner.ts';
import type { EvalCase } from '../evals/explain-eval.ts';
import { consoleAgent } from '../specialists/console.ts';
import { domAgent } from '../specialists/dom.ts';
import { networkAgent } from '../specialists/network.ts';
import { responsiveAgent } from '../specialists/responsive.ts';
import { runOnPage } from './agent-harness.ts';
import { FixtureSite } from './fixture-site.ts';
import { IDLE_MACHINE } from './idle-machine.ts';

const PAGES: readonly { agent: SpecialistAgent; path: string; scenarios: string[] }[] = [
  { agent: domAgent, path: '/dom-defects.html', scenarios: ['dom.core', 'dom.seo'] },
  { agent: consoleAgent, path: '/defects.html', scenarios: ['console.core'] },
  {
    agent: networkAgent,
    path: '/network-defects.html',
    scenarios: ['network.core', 'network.security-headers'],
  },
  { agent: responsiveAgent, path: '/responsive-defects.html', scenarios: ['responsive.core'] },
];

export async function collectCases(): Promise<EvalCase[]> {
  const site = await FixtureSite.start();
  const pool = await BrowserPool.start({ allowLocal: true, machine: IDLE_MACHINE });
  try {
    const cases: EvalCase[] = [];
    for (const { agent, path, scenarios } of PAGES) {
      const result = await runOnPage({ pool, agent, url: site.url(path), scenarios });
      if (result.findings.length > 0) cases.push({ agentId: result.agentId, findings: result.findings });
    }
    return cases;
  } finally {
    await pool.close();
    await site.close();
  }
}
