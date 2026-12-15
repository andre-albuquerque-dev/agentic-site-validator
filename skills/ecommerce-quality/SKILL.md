---
name: ecommerce-quality
description: Checks store pages without buying anything - price formats by locale (including Brazilian real and installments), old and new prices and discounts, consistency between visible prices and structured data, product cards and stock states, and for stores selling in Brazil the price display, seller identification and withdrawal rules of Brazilian consumer law. Use when the site profile reports a product or product listing page.
license: Apache-2.0
metadata:
  author: agentic-site-validator
  version: "1.1"
---

# E-commerce quality

Add-to-cart, buy, checkout, wishlist and subscribe controls are audited (name, role, size, test ID, visible state) and never clicked.

When the store sells in Brazil (prices in R$, a page in Portuguese, or a `.br` domain), also read [Brazilian consumer rules](references/brazil-consumer-rules.md): the cash price next to the product image, payment-method discounts, credit terms, seller identification, a service channel and the right of withdrawal.

## Prices

- **Format by locale:** Brazilian Portuguese uses `R$ 1.234,56` (period for thousands, comma for decimals); US English uses `$1,234.56`. Separators must match the page's language and be consistent across the page.
- **Rendering:** every price has a currency; no `NaN`, `undefined` or empty value; no zero price unless the product is labeled free; no negative price.
- **Old and new prices:** the old price, usually struck through, is higher than the new one. A shown discount matches `(old − new) ÷ old` within one percentage point.
- **Installments:** for "10x de R$ 12,34 sem juros" (interest-free), installments times value equals the price within one cent per installment. With interest ("com juros"), the total is higher; do not flag it.
- **Structured data:** the `Offer` price and `priceCurrency` in JSON-LD match the visible price after normalizing formats. A different amount is `major`: search results would show the wrong price. A format-only difference is `info`.

## Product cards and listings

- Every card has an image, a name, a price and a link, with the same structure across cards.
- Long names are truncated with an ellipsis, and the full name stays available as the link's accessible name or a title.
- Stock states such as "esgotado" or "out of stock" are visible and match the structured data's `availability`.
- Cards share one test ID pattern (`testability-selectors`).

## Severity

| Defect | Severity |
|---|---|
| The main product's price is missing or broken | `critical` |
| Broken prices on some cards; an installment or discount that does not add up; structured data with a different price | `major` |
| Inconsistent separators or currency formats | `minor` |

## References

- schema.org: [Product](https://schema.org/Product) and [Offer](https://schema.org/Offer).
- Google Search Central: [Product structured data](https://developers.google.com/search/docs/appearance/structured-data/product).
- MDN: [`Intl.NumberFormat`](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Intl/NumberFormat).
