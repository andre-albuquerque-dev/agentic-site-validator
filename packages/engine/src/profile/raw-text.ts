/**
 * The length of the text in the HTML the server sent, before any script runs:
 * compared with the rendered text, it tells a server-rendered page from one
 * its scripts build (`renderingOf`).
 *
 * Read in Node, never in the site's page: a page that requires Trusted Types
 * (YouTube, Google's sites) refuses HTML given to `DOMParser` and logs the
 * refusal in its console, where the console agent would report it as the
 * site's own error. A length is all the profile needs, so a tag strip is
 * enough: comments, the head and the elements whose text never shows go first.
 *
 * One pass, forward only: the site writes this text, and regular expressions
 * that looked for each closing tag took 47 s on 200 KB of `<` (ADR-0039).
 */
const HIDDEN_ELEMENT = /<(script|style|noscript|template|svg)\b/y;
const BODY = /<body\b/y;
const ENTITY = /&(?:#\d+|#x[\da-f]+|[a-z][a-z\d]*);/gi;

export function rawTextLength(html: string): number {
  return visibleText(html).replace(ENTITY, '_').replace(/\s+/g, ' ').trim().length;
}

const matchAt = (pattern: RegExp, text: string, at: number): RegExpExecArray | null => {
  pattern.lastIndex = at;
  return pattern.exec(text);
};

/** The text outside tags, comments, the head and hidden elements. What never closes hides the rest, as in a browser. */
function visibleText(html: string): string {
  // ASCII only, so every position is the same in both strings.
  const lower = html.replace(/[A-Z]+/g, (letters) => letters.toLowerCase());
  let parts: string[] = [];
  let at = 0;
  while (at < html.length) {
    const open = lower.indexOf('<', at);
    if (open === -1) break;
    parts.push(html.slice(at, open), ' ');
    // What came before the body is the head.
    if (matchAt(BODY, lower, open)) parts = [];
    const end = endOfMarkup(lower, open);
    if (end === -1) return parts.join('');
    at = end;
  }
  parts.push(html.slice(at));
  return parts.join('');
}

/** Where the tag, comment or hidden element that opens at `open` ends, or -1 when it never does. */
function endOfMarkup(lower: string, open: number): number {
  if (lower.startsWith('<!--', open)) return after(lower, '-->', open + 4);
  const hidden = matchAt(HIDDEN_ELEMENT, lower, open)?.[1];
  const close = hidden === undefined ? open : lower.indexOf(`</${hidden}`, open);
  return close === -1 ? -1 : after(lower, '>', close);
}

function after(text: string, mark: string, from: number): number {
  const at = text.indexOf(mark, from);
  return at === -1 ? -1 : at + mark.length;
}
