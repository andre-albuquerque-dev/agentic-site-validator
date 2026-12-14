/**
 * Validation engine: orchestrator, agents, browser layer, optional Claude
 * layer, safety and report. It depends on neither the server nor the UI, so a
 * CLI or a CI integration can reuse it (ADR-0003).
 */
export const ENGINE_NAME = '@agentic-site-validator/engine';

export * from './schemas/contract.ts';
export * from './schemas/messages.ts';
export * from './schemas/report.ts';
export { runValidation, RECON_TIMEOUT_MS } from './orchestrator/run-validation.ts';
export type { EngineDependencies, Reconnaissance, RunRequest } from './orchestrator/run-validation.ts';
export type { AgentContext, SpecialistAgent } from './orchestrator/agent-runner.ts';
export { timelineFromLog } from './report/timeline.ts';
export { consolidate } from './report/incidents.ts';
export { EventBus } from './messaging/event-bus.ts';
export { EvidenceBoard } from './messaging/evidence-board.ts';
export { Redactor } from './safety/redaction.ts';
export { checkAddress } from './safety/public-address.ts';
export { ensurePublicHost, IntakeError, parseTarget, RedirectGuard } from './safety/url-intake.ts';
export { ResourceGuard } from './safety/resource-guard.ts';
export { retry } from './resilience/retry.ts';
export { StepOutcome, StepRecorder } from './resilience/step-recorder.ts';
export { manualClock, systemClock, type Clock } from './core/clock.ts';
export { buildReport } from './report/build-report.ts';
