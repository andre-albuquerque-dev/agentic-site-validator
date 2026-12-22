/**
 * Prints the exported report as a PDF (ADR-0045), with the Chromium the tool
 * already has. The report quotes text from strangers' pages, so it is printed
 * as data: no script runs, and the browser is offline and loads nothing.
 */
import { launchChromium } from '../browser/browser-pool.ts';
import { escapeXml } from './junit.ts';

export interface PdfFooter {
  /** Who made the tool, in the reader's language. */
  author: string;
  /** The page's number, with `{n}` and `{total}` in their places. */
  page: string;
}

const TIMEOUT_MS = 30_000;
const LOGO =
  '<svg width="13" height="13" viewBox="0 0 100 100"><path fill="#1f2744" d="M20 17H71A14 14 0 0 1 85 31V77A14 14 0 0 1 71 91H20A14 14 0 0 1 6 77V31A14 14 0 0 1 20 17Z"/><g fill="none" stroke-linecap="round" stroke-linejoin="round"><path stroke="#fff" stroke-width="25" d="M27 58L45 76L90 22"/><path stroke="#3f57d6" stroke-width="13" d="M27 58L45 76L90 22"/></g></svg>';

/** The foot of every sheet. Chromium fills the two numbers in by their class. */
export function footerHtml({ author, page }: PdfFooter): string {
  const numbers = escapeXml(page)
    .replace('{n}', '<span class="pageNumber"></span>')
    .replace('{total}', '<span class="totalPages"></span>');
  return `<div style="display:flex;align-items:center;gap:6px;width:100%;padding:0 12mm;font:8px system-ui,sans-serif;color:#4b5675;-webkit-print-color-adjust:exact">${LOGO}<span>Agentic Site Validator</span><span style="flex:1;text-align:center">${escapeXml(author)}</span><span>${numbers}</span></div>`;
}

export async function renderPdf(html: string, footer: PdfFooter): Promise<Buffer> {
  const browser = await launchChromium({ timeout: TIMEOUT_MS });
  try {
    const context = await browser.newContext({ javaScriptEnabled: false, offline: true });
    context.setDefaultTimeout(TIMEOUT_MS);
    const page = await context.newPage();
    await page.route('**/*', (route) => route.abort());
    await page.setContent(html, { waitUntil: 'load' });
    return await page.pdf({
      format: 'A4',
      printBackground: true,
      displayHeaderFooter: true,
      headerTemplate: '<span></span>',
      footerTemplate: footerHtml(footer),
      // The margins are the stylesheet's (@page); at this scale the text prints at about 10 points.
      preferCSSPageSize: true,
      scale: 0.8,
      outline: true,
      tagged: true,
    });
  } finally {
    await browser.close();
  }
}
