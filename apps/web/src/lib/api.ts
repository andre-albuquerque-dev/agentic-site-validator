/** The local server's API (ADR-0034). Every call goes to the page's own origin. */
import type { BusEvent, LoadTestSummary, Report } from '@agentic-site-validator/engine';
import type { Language } from '../i18n/types.ts';

export type { BusEvent, LoadTestSummary, Report };

export interface RunEnd {
  status: Report['status'] | 'error';
  reason?: string;
}

export interface RunView {
  runId: string;
  url: string;
  startedAt: string;
  end?: RunEnd;
  awaitingConfirmation?: LoadTestSummary;
}

export interface GradeSummary {
  grade: string | null;
  score: number | null;
}

export interface ReportSummary {
  runId: string;
  url: string;
  status: Report['status'];
  technical: GradeSummary;
  design: GradeSummary;
  /** The design was measured on earlier scales, so its score does not compare with a new one (ADR-0048). */
  earlierScales?: true;
  startedAt: string;
  finishedAt: string;
  deletesAt: string;
}

export interface StartOptions {
  loadTest?: boolean;
  ownershipToken?: string;
  allowLocal?: boolean;
  claude?: boolean;
  /** Claude looks at the page's images too, and its opinion is half of the design grade (ADR-0043). */
  designReview?: boolean;
  /** The language Claude writes in. */
  language?: Language;
}

export class ApiError extends Error {
  readonly status: number;
  /** The running run, when the server refused a second one. */
  readonly runId: string | undefined;

  constructor(status: number, message: string, runId?: string) {
    super(message);
    this.status = status;
    this.runId = runId;
  }
}

async function call<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(path, init);
  if (response.status === 204) return undefined as T;
  const body = (await response.json().catch(() => ({}))) as { error?: string; runId?: string };
  if (!response.ok)
    throw new ApiError(response.status, body.error ?? `HTTP ${String(response.status)}`, body.runId);
  return body as T;
}

const json = (body: unknown): RequestInit => ({
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify(body),
});

export const api = {
  /** Prints the exported report as a PDF; `footer` repeats on every page. */
  pdf: async (html: string, footer: { author: string; page: string }): Promise<Blob> => {
    const response = await fetch('/api/pdf', json({ html, ...footer }));
    if (!response.ok) throw new ApiError(response.status, `HTTP ${String(response.status)}`);
    return response.blob();
  },
  startRun: (url: string, options: StartOptions) => call<RunView>('/api/runs', json({ url, options })),
  activeRun: () => call<RunView | undefined>('/api/runs/active'),
  run: (runId: string) => call<RunView>(`/api/runs/${runId}`),
  cancel: (runId: string) => call<{ cancelled: boolean }>(`/api/runs/${runId}/cancel`, json({})),
  confirmLoadTest: (runId: string, accept: boolean) =>
    call<{ accepted: boolean }>(`/api/runs/${runId}/confirm-load-test`, json({ accept })),
  reports: () => call<ReportSummary[]>('/api/reports'),
  report: (runId: string) => call<Report>(`/api/reports/${runId}`),
  deleteReport: (runId: string) => call<undefined>(`/api/reports/${runId}`, { method: 'DELETE' }),
  deleteAllReports: () => call<{ deleted: number }>('/api/reports', { method: 'DELETE' }),
};

export const exportLinks = (runId: string) => ({
  json: `/api/reports/${runId}?download=1`,
  junit: `/api/reports/${runId}/junit.xml`,
});
