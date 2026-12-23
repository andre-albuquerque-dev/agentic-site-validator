import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { describe, expect, it } from 'vitest';
import { footerHtml, renderPdf } from './pdf.ts';

const FOOTER = { author: 'Created by Andre Albuquerque', page: 'Page {n} of {total}' };

describe('the PDF of a report (ADR-0045)', () => {
  it('names the author and numbers the page at the foot, and escapes both texts', () => {
    const html = footerHtml(FOOTER);
    expect(html).toContain('Created by Andre Albuquerque');
    expect(html).toContain('Page <span class="pageNumber"></span> of <span class="totalPages"></span>');
    expect(html).toContain('<svg');
    expect(footerHtml({ ...FOOTER, author: '<img src=x>' })).toContain('&lt;img src=x&gt;');
  });

  it('prints the page without running its scripts or loading anything', async () => {
    const asked: string[] = [];
    const server = createServer((request, response) => {
      asked.push(request.url ?? '');
      response.end();
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const origin = `http://127.0.0.1:${String((server.address() as AddressInfo).port)}`;
    try {
      const pdf = await renderPdf(
        `<h1>Report</h1><img src="${origin}/image.png"><link rel="stylesheet" href="${origin}/a.css">
         <iframe src="${origin}/frame"></iframe><script>fetch('${origin}/script')</script>`,
        FOOTER,
      );
      expect(pdf.subarray(0, 5).toString()).toBe('%PDF-');
      expect(asked).toEqual([]);
    } finally {
      server.close();
    }
  }, 60_000);
});
