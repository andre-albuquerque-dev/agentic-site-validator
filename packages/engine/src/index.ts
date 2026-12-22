/**
 * Validation engine: orchestrator, agents, browser layer, optional Claude
 * layer, safety and report. It depends on neither the server nor the UI, so a
 * CLI or a CI integration can reuse it (ADR-0003).
 */
export const ENGINE_NAME = '@agentic-site-validator/engine';

export * from './schemas/contract.ts';
export * from './schemas/messages.ts';
export * from './schemas/report.ts';
export { runValidation, RECON_ATTEMPTS, RECON_TIMEOUT_MS } from './orchestrator/run-validation.ts';
export type { EngineDependencies, RunRequest } from './orchestrator/run-validation.ts';
export { createReconnaissance, type ReconContext, type Reconnaissance } from './profile/reconnaissance.ts';
export {
  Captures,
  createCapturer,
  createDriver,
  unavailableReason,
  type CaptureOutcome,
  type CaptureReader,
  type Drive,
  type LiveView,
  type TakeCapture,
} from './capture/captures.ts';
export { Capture, type CaptureData } from './schemas/capture.ts';
export type { AgentContext, SpecialistAgent } from './orchestrator/agent-runner.ts';
export { timelineFromLog } from './report/timeline.ts';
export { consolidate } from './report/incidents.ts';
export { consoleAgent } from './specialists/console.ts';
export { domAgent } from './specialists/dom.ts';
export { performanceAgent } from './specialists/performance.ts';
export { networkAgent } from './specialists/network.ts';
export { responsiveAgent } from './specialists/responsive.ts';
export { visualAgent } from './specialists/visual.ts';
export { EventBus } from './messaging/event-bus.ts';
export { EvidenceBoard } from './messaging/evidence-board.ts';
export { Redactor } from './safety/redaction.ts';
export { checkAddress } from './safety/public-address.ts';
export { ensurePublicHost, IntakeError, parseTarget, RedirectGuard } from './safety/url-intake.ts';
export { ResourceGuard, type ResourceProbes } from './safety/resource-guard.ts';
export { EgressProxy, type Refusal } from './safety/egress-proxy.ts';
export { decide, type GuardDecision, type GuardPhase } from './safety/request-guard.ts';
export { BrowserPool, TOOL_TAG } from './browser/browser-pool.ts';
export type { BlockedRequest, BrowserSession } from './browser/session.ts';
export { DESKTOP, DEVICE_IDS, DEVICES, type DeviceId, type DeviceProfile } from './browser/devices.ts';
export {
  DEFAULT_READINESS,
  escalateReadiness,
  waitForReady,
  type ReadinessOptions,
} from './browser/readiness.ts';
export { handleConsent, type ConsentOutcome } from './browser/consent.ts';
export { maskedScreenshot } from './browser/screenshot.ts';
export { retry } from './resilience/retry.ts';
export { StepOutcome, StepRecorder } from './resilience/step-recorder.ts';
export { manualClock, systemClock, type Clock } from './core/clock.ts';
export { escalate, ESCALATION_FACTOR, formatDuration } from './core/capacity.ts';
export { buildReport } from './report/build-report.ts';
export { readStoredReport } from './report/stored.ts';
export { renderPdf, type PdfFooter } from './report/pdf.ts';
export { escapeXml, toJUnit, type JUnitOptions } from './report/junit.ts';
export { openEngine, SPECIALISTS, type EngineOptions, type OpenEngine } from './orchestrator/open-engine.ts';
export type { ConfirmLoadTest, LoadTestSummary } from './orchestrator/load-gate.ts';
export { TokenAccount } from './claude/account.ts';
export { ClaudeCaller, type ClaudeOutcome, type ClaudeRequest } from './claude/caller.ts';
export { costOf, MODELS, PRICES, type Model } from './claude/pricing.ts';
export { effortFor, loadRoles, roleOf, type ClaudeRole } from './claude/roles.ts';
export { SkillLibrary, type SkillSummary } from './claude/skills.ts';
export { anthropicSend, environmentSend, type ClaudeReply, type SendMessage } from './claude/transport.ts';
