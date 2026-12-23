---
name: performance-diagnosis
description: Interprets lab and field performance data and finds what dominates - Core Web Vitals thresholds, lab versus field, variance across runs, LCP subparts, INP phases, layout shift sources and resource weight - then recommends the fixes with the largest measured savings first. Use when a metric needs improvement or is poor, or when writing performance recommendations.
license: Proprietary (see LICENSE)
metadata:
  author: agentic-site-validator
  version: "1.0"
---

# Performance diagnosis

## Thresholds, at the 75th percentile

| Metric | Good | Poor | Note |
|---|---|---|---|
| LCP | ≤ 2.5 s | > 4.0 s | Core Web Vital |
| INP | ≤ 200 ms | > 500 ms | Core Web Vital; field data or a measured interaction |
| CLS | ≤ 0.1 | > 0.25 | Core Web Vital |
| FCP | ≤ 1.8 s | > 3.0 s | |
| TTFB | ≤ 0.8 s | > 1.8 s | Not a Core Web Vital |

Total Blocking Time is a lab proxy for INP and has no field threshold.

## Lab and field

- Lighthouse simulates one throttled visit; the Chrome UX Report summarizes real Chrome visits over the previous 28 days. Report them separately.
- When they disagree, field data describes what visitors live through; lab data explains why.
- Use the median of three lab runs. When the spread is more than a fifth of the median, lower the confidence and say so.

## LCP by subparts

| Subpart | Typical share | When it dominates |
|---|---|---|
| Time to first byte | about 40% | Server time, missing CDN caching, redirects |
| Resource load delay | under 10% | The LCP resource is found late: a lazy-loaded LCP image, an image set by JavaScript or CSS, no `fetchpriority="high"` or preload |
| Resource load duration | about 40% | The resource is too heavy: format, dimensions, compression |
| Element render delay | under 10% | Render-blocking CSS or JavaScript, fonts, client rendering, main-thread work |

The shares are guidelines, not rules. Shrinking one subpart can move the time into another, so check all four before recommending.

## INP by phases

- **Input delay:** long tasks running when the visitor interacts, often third-party scripts or hydration.
- **Processing duration:** the cost of the event handlers.
- **Presentation delay:** rendering after the handlers, which a large DOM makes worse.

Tasks over 50 ms are long tasks.

## Layout shift sources

Images and iframes without dimensions, ads and embeds injected without reserved space, web fonts that swap with different metrics, banners inserted above content, and animated layout properties. Attribute every shift to the elements that moved.

## Resources

Bytes by type, the third-party share, render-blocking resources, unused JavaScript and CSS, image formats and sizes, and the number of font files.

## Recommend

- Only fixes with an estimated saving, the largest first, each with its basis, such as a Lighthouse estimate or a subpart share.
- Be specific: "serve the 450 KB hero JPEG as AVIF at 1200 px wide", not "optimize images".
- When the page is fast, say so in one sentence.

## References

- web.dev: [Web Vitals](https://web.dev/articles/vitals), [Optimize LCP](https://web.dev/articles/optimize-lcp), [Optimize INP](https://web.dev/articles/optimize-inp), [CLS](https://web.dev/articles/cls), [FCP](https://web.dev/articles/fcp) and [TTFB](https://web.dev/articles/ttfb).
- Chrome for Developers: [Lighthouse performance scoring](https://developer.chrome.com/docs/lighthouse/performance/performance-scoring) and [Chrome UX Report](https://developer.chrome.com/docs/crux).
- [debug-optimize-lcp](https://github.com/ChromeDevTools/chrome-devtools-mcp/tree/09ccf1c00bcbe3fa8d4d89fd1313c6cca69bc0e9/skills/debug-optimize-lcp) (Chrome DevTools, Apache-2.0): the subpart workflow and the pitfall of shifting time between subparts.
- [web-perf](https://github.com/cloudflare/skills/tree/a1a43d22585a/skills/web-perf) (Cloudflare, Apache-2.0): quantified, prioritized and specific recommendations.
