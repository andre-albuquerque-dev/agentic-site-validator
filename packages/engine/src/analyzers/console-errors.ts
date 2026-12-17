/**
 * The analyzers of the console agent (docs/CHECKS.md, Console). Each reads a
 * capture, never a live page, so it is a pure function of its input and runs
 * in a golden test or a worker thread alike (ADR-0018). A capture that met an
 * obstacle makes the check inconclusive, never a finding.
 *
 * One defect is reported once:
 * - the browser's own "Failed to load resource" and "Mixed Content" messages
 *   belong to the network agent;
 * - with `separate.hydration`, hydration errors go to `console.no-hydration-errors`;
 * - with `separate.thirdParty`, errors from other sites' scripts go to
 *   `console.third-party-errors`, and `console.no-errors` keeps the page's own.
 *
 * An uncaught exception whose stack names no script counts as the page's own.
 *
 * Errors seen in one capture are `possible`; the agent confirms them against
 * another load before calling them confirmed (analyzers/confirm.ts).
 */
import { clip } from '../core/text.ts';
import { requireCheck, type CheckDefinition } from '../checks/catalog.ts';
import { judgeCheck } from '../checks/judge.ts';
import type { CheckReport } from '../orchestrator/agent-runner.ts';
import { hostOf } from '../core/urls.ts';
import { siteOf } from '../profile/classify.ts';
import type { CaptureData } from '../schemas/capture.ts';
import { TEXT_LIMITS, type Finding } from '../schemas/contract.ts';

export const CHECK_ID = 'console.no-errors';
/** Distinct errors turned into findings per check; the measurement still counts them all. */
export const MAX_ERROR_FINDINGS = 5;

/**
 * The browser's own messages about requests: a failed one belongs to the
 * network agent's request checks, an insecure one to `network.no-mixed-content`.
 */
export const NETWORK_MESSAGE = /^(?:Failed to load resource\b|Mixed Content:)/;

/**
 * Hydration mismatches as React, Vue, Nuxt, Svelte and Angular report them, in
 * development and in production builds (React's minified errors 418, 423 and 425;
 * Angular's NG05xx codes).
 */
export const HYDRATION =
  /hydrat(?:ion|ing)[^.]*(?:mismatch|failed|did not match|error)|did not match\. Server:|Text content does not match server-rendered HTML|Minified React error #(?:418|423|425)\b|react\.dev\/errors\/(?:418|423|425)\b|\bNG05\d\d\b|hydration_mismatch/i;

export interface ConsoleError {
  text: string;
  source: string | undefined;
  uncaught: boolean;
  thirdParty: boolean;
}

export interface ConsoleAnalysis {
  report: CheckReport;
  findings: Finding[];
}

export interface Separation {
  hydration?: boolean;
  thirdParty?: boolean;
}

const checks = {
  errors: requireCheck(CHECK_ID),
  interaction: requireCheck('console.no-interaction-errors'),
  hydration: requireCheck('console.no-hydration-errors'),
  thirdParty: requireCheck('console.third-party-errors'),
};

/** The capture's errors, from the given positions on: uncaught exceptions first. */
export function consoleErrors(capture: CaptureData, from = { console: 0, pageErrors: 0 }): ConsoleError[] {
  const site = siteOf(hostOf(capture.finalUrl) ?? '');
  const isThirdParty = (source: string | undefined) => {
    const host = source === undefined ? undefined : hostOf(source);
    return host !== undefined && siteOf(host) !== site;
  };
  return [
    ...capture.pageErrors.slice(from.pageErrors).map((e) => ({
      text: e.message,
      source: e.source,
      uncaught: true,
      thirdParty: isThirdParty(e.source),
    })),
    ...capture.console
      .slice(from.console)
      .filter((c) => c.level === 'error' && !NETWORK_MESSAGE.test(c.text))
      .map((c) => ({ text: c.text, source: c.source, uncaught: false, thirdParty: isThirdParty(c.source) })),
  ];
}

/** `console.no-errors`: the page's own errors while it loads. */
export function analyzeConsoleErrors(capture: CaptureData, separate: Separation = {}): ConsoleAnalysis {
  const errors = consoleErrors(capture).filter(
    (e) => !(separate.hydration && HYDRATION.test(e.text)) && !(separate.thirdParty && e.thirdParty),
  );
  return analyze(checks.errors, capture, errors, 'while the page loads');
}

/** `console.no-hydration-errors`: errors and warnings that report a hydration mismatch. */
export function analyzeHydration(capture: CaptureData): ConsoleAnalysis {
  const warnings = capture.console
    .filter((c) => c.level === 'warning')
    .map((c) => ({ text: c.text, source: c.source, uncaught: false, thirdParty: false }));
  const mismatches = [...consoleErrors(capture), ...warnings].filter((e) => HYDRATION.test(e.text));
  return analyze(checks.hydration, capture, mismatches, 'while the page hydrates');
}

/** `console.third-party-errors`: errors logged by other sites' scripts; a heuristic, so `review`. */
export function analyzeThirdPartyErrors(capture: CaptureData): ConsoleAnalysis {
  const errors = consoleErrors(capture).filter((e) => e.thirdParty);
  return analyze(checks.thirdParty, capture, errors, 'from a third-party script');
}

/**
 * `console.no-interaction-errors`: errors that appear only after the safe
 * interactions of an interaction capture. An error the page already logged
 * before them is the load's, reported by `console.no-errors`.
 */
export function analyzeInteractionErrors(capture: CaptureData): ConsoleAnalysis {
  const { interactions } = capture;
  const device = capture.device;
  if (!interactions) {
    const reason = `capture ${capture.id} has no interactions`;
    return {
      report: { checkId: checks.interaction.id, status: 'inconclusive', reason, device },
      findings: [],
    };
  }
  const done = interactions.actions.filter((a) => a.outcome === 'done');
  if (done.length === 0 && !capture.blocked) {
    const refused = interactions.actions.map((a) => a.reason ?? a.outcome).join('; ') || 'none found';
    const reason = `no safe control could be used: ${refused}`;
    return {
      report: { checkId: checks.interaction.id, status: 'inconclusive', reason, device },
      findings: [],
    };
  }
  const before = new Set(
    consoleErrors({
      ...capture,
      console: capture.console.slice(0, interactions.consoleFrom),
      pageErrors: capture.pageErrors.slice(0, interactions.pageErrorsFrom),
    }).map((e) => e.text),
  );
  const after = consoleErrors(capture, {
    console: interactions.consoleFrom,
    pageErrors: interactions.pageErrorsFrom,
  }).filter((e) => !before.has(e.text));
  const used = done.map((a) => a.detail ?? a.action).join(', ');
  return analyze(checks.interaction, capture, after, `after using the page controls (${used})`);
}

function analyze(
  check: CheckDefinition,
  capture: CaptureData,
  errors: readonly ConsoleError[],
  when: string,
): ConsoleAnalysis {
  const device = capture.device;
  if (capture.blocked) {
    const reason = `capture ${capture.id} met an obstacle (${capture.blocked.kind}: ${capture.blocked.reason})`;
    return { report: { checkId: check.id, status: 'inconclusive', reason, device }, findings: [] };
  }
  const distinct = [...new Map(errors.map((e) => [e.text, e])).values()];
  const status = judgeCheck(check, errors.length);
  const findings = status === 'passed' ? [] : distinct.slice(0, MAX_ERROR_FINDINGS).map(toFinding);
  const metric = check.threshold?.metric ?? 'errors';
  return {
    report: {
      checkId: check.id,
      status,
      device,
      measurements: [{ name: metric, value: errors.length, unit: 'count', device, capture: capture.id }],
      findingIds: findings.map((f) => f.id),
      confidence: 'possible',
      evidence: distinct.map((e) => e.text),
    },
    findings,
  };

  function toFinding(error: ConsoleError, index: number): Finding {
    const kind = error.uncaught ? 'Uncaught exception' : 'Console error';
    return {
      id: `${check.id}#${String(index + 1)}`,
      agentId: 'console',
      checkId: check.id,
      scenarioId: check.scenarioId,
      severity: check.severity,
      confidence: 'possible',
      title: clip(`${kind} ${when}: ${error.text}`, TEXT_LIMITS.title),
      description: clip(
        `The page logged this error ${when} (capture ${capture.id}, ${device}).`,
        TEXT_LIMITS.description,
      ),
      evidence: [
        {
          kind: 'console',
          level: 'error',
          text: error.text,
          ...(error.source ? { source: error.source } : {}),
        },
      ],
      recommendation: RECOMMENDATIONS[check.id] ?? 'Fix the code that raises this error.',
      references: [],
      devices: [device],
    };
  }
}

const RECOMMENDATIONS: Readonly<Record<string, string>> = {
  'console.no-errors': 'Fix the code that raises this error, or handle the failure it reports.',
  'console.no-interaction-errors': 'Fix the handler of the control that raises this error when it is used.',
  'console.no-hydration-errors':
    'Render the same HTML on the server and the client: move values that differ, such as dates or random IDs, into an effect.',
  'console.third-party-errors':
    'Update or reconfigure the third-party integration that logs this error, or ask its vendor.',
};
