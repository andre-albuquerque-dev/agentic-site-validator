---
name: testability-selectors
description: Ranks locators for every interactive element, tests whether they resolve to exactly one element and survive a reload, and suggests data-testid, id or class names where no resilient locator exists, each with a Playwright example. Use when auditing a page's testability or suggesting test attributes.
license: Proprietary (see LICENSE)
metadata:
  author: agentic-site-validator
  version: "1.0"
---

# Testability selectors

## Rank the candidates

Prefer what users perceive, then dedicated test attributes:

1. Role and accessible name: `getByRole('button', { name: 'Add to cart' })`
2. Label: `getByLabel('E-mail')`
3. Placeholder: `getByPlaceholder('Search products')`
4. Text, for non-interactive content: `getByText('Free shipping')`
5. Alt text and title: `getByAltText`, `getByTitle`
6. Test ID: `getByTestId('cart-checkout-button')`, which reads `data-testid` by default
7. CSS, only when stable and meaningful, such as a unique semantic `id`

Never XPath, never positions such as `nth-child`.

## Test resilience

A locator is resilient when it:

- resolves to exactly one element (Playwright's strictness);
- resolves to the same element after a reload;
- does not depend on generated values: React IDs such as `:r1:`, `ember123`, `mui-123`, hashed classes such as `css-1a2b3c`, `sc-…` or `jsx-…`;
- does not depend on content that changes, such as prices, dates, counts or stock;
- on multilingual sites, does not depend on visible text when another language would break it.

## Suggest attributes

- **Accessible name first.** When an element has no accessible name, suggest one, such as `aria-label="Close"`. It fixes the experience for screen reader users and makes a role locator possible.
- **`data-testid`** in kebab-case, built from context, purpose and element type: `header-search-input`, `cart-checkout-button`, `newsletter-email-input`.
- **Repeated items** get one test ID for the whole list, combined with a filter: `page.getByTestId('product-card').filter({ hasText: 'Blue mug' })`. Never number items by position.
- **`id`** only where a label, an ARIA reference or an in-page link needs it, and unique.
- **Semantic class names** only when classes are hashed and the team needs styling hooks; tests should still prefer test IDs.

## Each suggestion shows

| Field | Example |
|---|---|
| Element | The "×" button in the cookie dialog |
| Current best locator | `.css-1x2y3z > button:nth-child(2)` |
| Weakness | Hashed class and position: breaks on the next build |
| Proposed attribute | `aria-label="Close"` and `data-testid="cookie-dialog-close-button"` |
| Resulting locator | `page.getByRole('button', { name: 'Close' })` |

## Testability score

The share of interactive elements (buttons, links, form fields and elements with interactive roles) that have a resilient locator. Report it with the counts behind it.

## References

- Playwright: [Locators](https://playwright.dev/docs/locators) and [Best practices](https://playwright.dev/docs/best-practices), which recommend user-facing attributes over XPath or CSS and prioritizing role locators.
- Testing Library: [query priority](https://testing-library.com/docs/queries/about/#priority).
- [WAI-ARIA Authoring Practices Guide](https://www.w3.org/WAI/ARIA/apg/).
