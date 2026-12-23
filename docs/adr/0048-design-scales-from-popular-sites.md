# ADR-0048: The design scales are set on 200 popular Brazilian sites and corrected with people's ratings

- **Status:** Accepted
- **Date:** 2026-12-22
- **Amends:** [ADR-0043](0043-design-grade-and-review.md) (the criteria, their scales, the shares and how far to trust them)

## Context

The scales came from 73 sites and one AI model's opinion of their images. The maintainer asked for a basis made by people, found on the internet, and for the 200 sites Brazilians visit the most.

No public set of ratings by people covers today's Brazilian sites, so the two needs were met apart:

- **People.** [Delitzas et al., 2023](https://doi.org/10.1016/j.ijhcs.2023.103019) published [images of web pages with the ratings people gave them](https://github.com/calista-ai/website-aesthetics-datasets).
- **Sites.** The [Chrome UX Report's list for Brazil](https://github.com/InternetHealthReport/crux-top-lists-country), November 2026, gives the thousand most visited origins in bands. It does not publish exact positions.

## Decision

1. **200 sites.** Home pages from that list: social networks, news, technology, stores, services, banks, government, education and entertainment. A site that blocked the browser, or showed only a wall or an overlay, gave its place to another from the same list. No block was worked around. Together with the 73 earlier sites, 273.
2. **The reference score.** The model that rated the 73 sites rated the 200 by their images. It also rated 100 of the images people had rated, without seeing their scores. The two agreed at .77 (Pearson) and .68 (Spearman), 7 points apart on average. The model liked plain, nearly empty pages more than people did, so every reference score was corrected for that.
3. **One more criterion, `visual.ads`.** The room ads take in the first two screens followed the reference more closely than any other measure. Its limit is the [Better Ads Standards'](https://www.betterads.org/mobile-ad-density-higher-than-30/) 30%. It counts only slots that carry an ad network's own marks.
4. **New limits and shares,** in [CHECKS.md](../CHECKS.md#design). A criterion takes up to 25% when it weighs more and up to 15% otherwise. Values were chosen from short lists of round numbers, and only scales about taste could move: those that come from a standard, such as contrast, stayed.
5. **The report compares.** It says how many in ten of the 200 popular sites the page's measured design is ahead of.

## How far to trust the measured grade

A third of the sites, 87, was kept apart and never used to choose a value:

| Sites kept apart | Rule | Average distance | Order (Spearman) | Scores (Pearson) |
|---|---|---|---|---|
| 67 popular Brazilian ones | Before | 15.5 points | .14 | .21 |
| | Now | 11.9 points | .41 | .42 |
| 20 varied ones, from dated to current | Before | 9.8 points | .92 | .92 |
| | Now | 8.8 points | .91 | .91 |

The final values were compared with two close variants after this table's first version was seen. All three were within half a point on the popular sites.

- **It tells a dated page from a current one well, and orders today's popular sites only roughly.** Most of those are competently made, and what sets them apart is what these measures do not see, such as the quality of a photo.
- **The people rated other pages, some years old, and probably not Brazilians.** Their scores corrected the reference. They did not rate the 200 sites.
- **It overrates some bare pages and underrates bold ones** that break the usual rules, such as TikTok and Twitch.

## Alternatives considered

- **Measure the pages people rated, from the Internet Archive.** The archived copies come without their styles or do not open, so they cannot be measured. Rejected.
- **Let every limit move freely.** The fit was a little closer, with limits nobody could defend, such as full points only for a page with no text. Rejected.
- **A trained model.** It gives a number without a reason ([ADR-0043](0043-design-grade-and-review.md)). Rejected.

## Consequences

- Design grades from earlier versions do not compare with new ones, so the report never says that one moved between the two.
- The tool's own pages are held to the same scales: its home page gets 81, and its report page, which is words only by choice ([ADR-0044](0044-a-report-for-the-owner-of-the-site.md)), went from 88 to 76.
- A news portal full of ads no longer gets a high design grade.
- Asking 10 to 15 people to rate some of the 200 sites is still what would improve this the most.
