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
 */
const HIDDEN_ELEMENTS = /<(script|style|noscript|template|svg)\b[^>]*>[\s\S]*?<\/\1\s*>/gi;
const COMMENT = /<!--[\s\S]*?-->/g;
const TAG = /<[^>]*>/g;
const ENTITY = /&(?:#\d+|#x[\da-f]+|[a-z][a-z\d]*);/gi;

export function rawTextLength(html: string): number {
  const withoutComments = html.replace(COMMENT, ' ');
  const body = /<body\b/i.exec(withoutComments);
  return (body ? withoutComments.slice(body.index) : withoutComments)
    .replace(HIDDEN_ELEMENTS, ' ')
    .replace(TAG, ' ')
    .replace(ENTITY, '_')
    .replace(/\s+/g, ' ')
    .trim().length;
}
