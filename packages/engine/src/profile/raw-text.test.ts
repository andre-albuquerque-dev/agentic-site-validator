import { describe, expect, it } from 'vitest';
import { rawTextLength } from './raw-text.ts';

describe('the text the server sent', () => {
  it('counts the body text once, with whitespace collapsed', () => {
    expect(
      rawTextLength(
        '<html><head><title>Shop</title></head><body><h1>Hi</h1>\n  <p>there  you</p></body></html>',
      ),
    ).toBe('Hi there you'.length);
  });

  it('leaves out comments and the elements whose text never shows', () => {
    const html =
      '<body><!-- note --><script>var a = "<p>x</p>";</script><style>p{}</style><noscript>Enable JS</noscript>' +
      '<template><p>later</p></template><svg><title>icon</title></svg><p>Shown</p></body>';
    expect(rawTextLength(html)).toBe('Shown'.length);
  });

  it('leaves out a comment that holds markup', () => {
    expect(rawTextLength('<body><!-- <p>old > new</p> --><p>Now</p></body>')).toBe('Now'.length);
  });

  it('counts an entity as one character, and reads a fragment without a body', () => {
    expect(rawTextLength('<p>Fish &amp; chips &#169; &#x2014;</p>')).toBe('Fish _ chips _ _'.length);
  });

  it('reads hostile markup once: what never closes hides the rest', () => {
    const started = performance.now();
    for (const piece of ['<', '<a', '<!--', '<svg>', '<script>', '<body', '<head>', '&', ' ']) {
      rawTextLength(piece.repeat(Math.floor(2_000_000 / piece.length)));
    }
    // Seconds at most, for 18 MB; the pattern this replaced took 47 s for 200 KB.
    expect(performance.now() - started).toBeLessThan(10_000);
    expect(rawTextLength('<body>Shown<script>var a = 1')).toBe('Shown'.length);
  });

  it('is empty for a shell its scripts fill', () => {
    expect(
      rawTextLength(
        '<!doctype html><html><body><div id="root"></div><script src="/app.js"></script></body></html>',
      ),
    ).toBe(0);
  });
});
