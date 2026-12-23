---
name: search-visibility
description: What one page shows to search engines, AI assistants and link previews, judged by Google Search Central, RFC 9309 and each AI crawler's own documentation - title, description, canonical, robots directives, hreflang and structured data; the robots.txt groups for training, search and user-requested AI fetchers; main content that exists only after scripts run; and Open Graph share previews. A blocked AI crawler is the owner's choice, reported as info, never as a defect. Use when running dom.seo, or when explaining why a page may be missing from search results, AI answers or shared links.
license: Proprietary (see LICENSE)
metadata:
  author: agentic-site-validator
  version: "1.0"
---

# Search visibility

One page, observed passively. The run reads `robots.txt` once, during reconnaissance, as information, and requests nothing else for this skill: no sitemap, no other page, and no `llms.txt`, which is a community proposal, not a standard. Rankings, traffic and index status cannot be seen from one page, so they are never reported.

Results follow the oracle: an HTML, HTTP or JSON standard can fail a check; Google's guidance asks for `review`; a choice the owner may make on purpose, such as blocking a crawler, is `info`.

## On the page

| Signal | Oracle | Result |
|---|---|---|
| No `title`, or an empty one | WCAG 2.2 SC 2.4.2; HTML requires one `title` in a normal document | `failed` |
| A `title` longer than a results page shows | Google sets no limit and shortens long title links to fit | `info` |
| No meta description | Google writes snippets mainly from the page's content, and uses the description when it describes the page better | `info` |
| Two canonical URLs that differ, from two `rel="canonical"` links or a link and a `Link` header | Consistency: the page contradicts itself; Google asks for one canonical per page | `failed` |
| A relative canonical URL | Google recommends absolute URLs | `review` |
| `noindex` in a robots meta tag or an `X-Robots-Tag` header | Google keeps the page out of Search, and so out of its AI features | `review`, `major`: right on a staging site, a launch defect in production |
| `nosnippet`, `max-snippet:0` or `data-nosnippet` | Google limits what it shows from that text, in results and in its AI features | `info` |
| An `hreflang` value that is not a valid BCP 47 language tag | HTML | `failed` |
| `hreflang` alternates that do not list the page itself | Google's documentation: each version lists itself and the others | `review` |
| JSON-LD that does not parse | JSON, RFC 8259 | `failed` |
| Structured data that describes content the visitor cannot see | Google's structured data policies | `review`; products and prices follow `ecommerce-quality` |

Do not report:

- the number of `h1` elements as a search problem: Google sets no rule on it, and the heading outline belongs to `semantic-html-aria`;
- platform-specific tags such as `twitter:*`: they are optional extensions of a share preview;
- keyword density, title wording or content length: they are taste, not signals.

## Robots.txt and AI crawlers

Read the file as RFC 9309 defines it: a crawler obeys the groups that name its token, and the `*` group only when none does; the longest matching path wins, and `Allow` wins a tie. A `robots.txt` that answers 4xx allows everything; one that answers 5xx makes compliant crawlers assume that everything is disallowed.

| Product | Token | Purpose | Follows robots.txt |
|---|---|---|---|
| Google | `Googlebot` | Search, including AI Overviews and AI Mode | Yes |
| Google | `Google-Extended` | Gemini training and grounding: a token with no crawler of its own, and no effect on Search | Yes |
| OpenAI | `GPTBot` | Training | Yes |
| OpenAI | `OAI-SearchBot` | ChatGPT search results | Yes |
| OpenAI | `ChatGPT-User` | Pages a user asks for | OpenAI says its rules may not apply |
| Anthropic | `ClaudeBot` | Training | Yes |
| Anthropic | `Claude-SearchBot` | Claude search results | Yes |
| Anthropic | `Claude-User` | Pages a user asks for | Yes |
| Perplexity | `PerplexityBot` | Perplexity search results | Yes |
| Perplexity | `Perplexity-User` | Pages a user asks for | Perplexity says it generally does not |

- The page disallowed for a search crawler (`Googlebot`, `OAI-SearchBot`, `Claude-SearchBot` or `PerplexityBot`): `review`, naming the products whose answers will not cite it.
- The page disallowed for a training token (`GPTBot`, `ClaudeBot` or `Google-Extended`): `info`. It is a legitimate choice; never recommend allowing training.
- A `robots.txt` that answers 5xx: `review`, `major`, since every compliant crawler stops. It may be momentary, so say that it was seen once.
- Rules for user-requested fetchers are information only: a person asked for the page, and two vendors say these fetchers may not follow the file.

## Content that machines can read

- Reconnaissance compares the server's HTML text with the rendered text. When the main content, such as the main heading, a product's name and price or an article's body, exists only after scripts run: `review`. Google renders JavaScript, but Vercel's measurements in December 2024 found that the main AI crawlers fetch HTML without running scripts. Give that date, since crawlers change.
- AI agents that act on pages read the same accessibility tree as assistive technology, so the names, roles and landmarks of `semantic-html-aria` serve both.

## Share previews

Social networks and messaging apps build link previews from Open Graph tags, whose protocol requires `og:title`, `og:type`, `og:image` and `og:url`.

- No `og:title` or no `og:image`: `review`, since shared links show no title or no image.
- An `og:image` or `og:url` that is not an absolute URL: `review`, since a preview cannot resolve it.

## References

- Google Search Central: [title links](https://developers.google.com/search/docs/appearance/title-link), [snippets](https://developers.google.com/search/docs/appearance/snippet), [canonical URLs](https://developers.google.com/search/docs/crawling-indexing/consolidate-duplicate-urls), [robots meta tag](https://developers.google.com/search/docs/crawling-indexing/robots-meta-tag), [localized versions](https://developers.google.com/search/docs/specialty/international/localized-versions), [structured data policies](https://developers.google.com/search/docs/appearance/structured-data/sd-policies), [JavaScript SEO basics](https://developers.google.com/search/docs/crawling-indexing/javascript/javascript-seo-basics) and [AI features and your website](https://developers.google.com/search/docs/appearance/ai-features).
- Crawler documentation: Google, [Google-Extended](https://developers.google.com/crawling/docs/google-extended); OpenAI, [Overview of OpenAI crawlers](https://developers.openai.com/api/docs/bots); Anthropic, [robots.txt controls](https://support.claude.com/en/articles/8896518); Perplexity, [Perplexity crawlers](https://docs.perplexity.ai/guides/perplexitybot).
- IETF: [RFC 9309](https://www.rfc-editor.org/rfc/rfc9309), the Robots Exclusion Protocol, and [RFC 8259](https://www.rfc-editor.org/rfc/rfc8259), JSON.
- [WCAG 2.2](https://www.w3.org/TR/WCAG22/#page-titled), SC 2.4.2; WHATWG HTML, [the `head` element](https://html.spec.whatwg.org/multipage/semantics.html#the-head-element) and [`hreflang`](https://html.spec.whatwg.org/multipage/links.html#attr-hyperlink-hreflang).
- Vercel, [The rise of the AI crawler](https://vercel.com/blog/the-rise-of-the-ai-crawler), December 2024.
- [The Open Graph protocol](https://ogp.me/).
- Adapted from [`seo-audit`, `ai-seo` and `schema`](https://github.com/coreyhaines31/marketingskills/tree/913b9028f339/skills) (coreyhaines31/marketingskills, MIT): the split between training, search and user-requested crawlers, and content hidden behind scripts.
