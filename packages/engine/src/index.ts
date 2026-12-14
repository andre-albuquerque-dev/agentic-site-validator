/**
 * Validation engine: orchestrator, agents, browser layer, optional Claude
 * layer, safety and report. It depends on neither the server nor the UI, so a
 * CLI or a CI integration can reuse it (ADR-0003). Modules land from stage 3
 * of docs/ROADMAP.md on.
 */
export const ENGINE_NAME = '@agentic-site-validator/engine';
