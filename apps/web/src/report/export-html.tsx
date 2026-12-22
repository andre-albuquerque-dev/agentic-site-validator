import { renderToStaticMarkup } from 'react-dom/server';
import type { Report } from '@agentic-site-validator/engine';
import { Footer, TopBar, WholePage } from '../components/ui.tsx';
import { CopyProvider } from '../i18n/copy.tsx';
import { LANG_TAG } from '../i18n/language.ts';
import type { Copy } from '../i18n/types.ts';
import type { ReportSummary } from '../lib/api.ts';
import { shortUrl } from '../lib/format.ts';
import { ReportView } from './ReportView.tsx';

/**
 * One standalone HTML file, readable offline (ADR-0019, section 6): the same
 * components as the report page in the language it is read in, with the
 * stylesheet and the fonts inside, and a content security policy that lets the
 * file load nothing at all.
 */
export function reportHtml({
  report,
  copy: { language, ui, checks, sources },
  css,
  deletesAt,
  previous,
}: {
  report: Report;
  copy: Copy;
  css: string;
  deletesAt?: string | undefined;
  previous?: ReportSummary | undefined;
}): string {
  const body = renderToStaticMarkup(
    <CopyProvider copy={{ language, ui, checks, sources }}>
      <WholePage value={true}>
        <TopBar />
        <ReportView report={report} deletesAt={deletesAt} previous={previous} />
        <Footer />
      </WholePage>
    </CopyProvider>,
  );
  return [
    '<!doctype html>',
    `<html lang="${LANG_TAG[language]}">`,
    '<head>',
    '<meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width, initial-scale=1">',
    `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; font-src data:">`,
    `<meta name="description" content="${escapeHtml(ui.meta.description)}">`,
    `<title>${escapeHtml(ui.meta.report(shortUrl(report.url)))}</title>`,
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

/** Hands a file to the browser to save. */
export function download(filename: string, file: Blob): void {
  const url = URL.createObjectURL(file);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  setTimeout(() => {
    URL.revokeObjectURL(url);
  }, 1000);
}
