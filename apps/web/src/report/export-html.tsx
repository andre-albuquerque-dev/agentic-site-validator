import { renderToStaticMarkup } from 'react-dom/server';
import type { Report } from '@agentic-site-validator/engine';
import { TopBar } from '../components/ui.tsx';
import { dateTime, shortUrl } from '../lib/format.ts';
import { ReportView } from './ReportView.tsx';

/**
 * One standalone HTML file, readable offline (ADR-0019, section 6): the same
 * components as the report page, the same stylesheets inlined, and a content
 * security policy that lets the file load nothing at all.
 */
export function reportHtml(report: Report, css: string, deletesAt?: string): string {
  const body = renderToStaticMarkup(
    <>
      <TopBar context={`Report of ${dateTime(report.startedAt)}`} />
      <ReportView report={report} {...(deletesAt ? { deletesAt } : {})} />
    </>,
  );
  const title = `Report: ${shortUrl(report.url)}`;
  return [
    '<!doctype html>',
    '<html lang="en">',
    '<head>',
    '<meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width, initial-scale=1">',
    `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:">`,
    `<meta name="description" content="Agentic Site Validator report, run ${report.runId}">`,
    `<title>${escapeHtml(title)}</title>`,
    `<style>${css.replaceAll('</style', '<\\/style')}</style>`,
    '</head>',
    `<body>${body}</body>`,
    '</html>',
    '',
  ].join('\n');
}

export function escapeHtml(text: string): string {
  return text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

/** Saves the export through the browser, with no server round trip. */
export function download(filename: string, text: string, type: string): void {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  setTimeout(() => {
    URL.revokeObjectURL(url);
  }, 1000);
}
