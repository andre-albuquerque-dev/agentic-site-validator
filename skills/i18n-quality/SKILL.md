---
name: i18n-quality
description: Checks pages that are not in English - the declared language, character encoding, untranslated keys and strings, locale formats for dates, numbers and currency, text expansion, right-to-left layout and the language switcher. Use when the site profile reports a language other than English or several languages.
license: Proprietary (see LICENSE)
metadata:
  author: agentic-site-validator
  version: "1.0"
---

# Internationalization quality

## Language

- `html[lang]` exists, is a valid language tag and matches the language of the visible text (WCAG 2.2 SC 3.1.1). Passages in another language carry their own `lang` (SC 3.1.2).
- `hreflang` links use valid language codes and absolute URLs. Only their syntax is checked; the other pages are not loaded.

## Encoding

`<meta charset="utf-8">` appears within the first 1024 bytes, or the `Content-Type` header declares the charset. A mismatch produces the mojibake described in `visual-defect-detection`.

## Untranslated content

- Message keys visible in the page, such as `checkout.title`.
- Interface strings left in another language, such as English buttons on a Portuguese page. With Claude, judge whether a word is a brand or a real omission.

## Locale formats

- Dates follow the page's language: `13/12/2026` in Portuguese, while `12/13/2026` is the US order. Numeric dates that are ambiguous between orders are worth an `info` note.
- Numbers and currency use the locale's separators (`ecommerce-quality`).
- Formats are consistent across the page.

## Text expansion

Translations are often longer than English. Check buttons, menus and labels for truncation or overflow, especially on phones.

## Right-to-left

Arabic, Hebrew, Persian and Urdu pages declare `dir="rtl"`, and the layout mirrors: navigation, icons with a direction, and text alignment.

## Language switcher

When the page has `hreflang` alternatives, a switcher exists and names each language in that language ("Português", "English"), not with flags alone.

## References

- W3C Internationalization: [Declaring language in HTML](https://www.w3.org/International/questions/qa-html-language-declarations) and [Declaring character encodings in HTML](https://www.w3.org/International/questions/qa-html-encoding-declarations).
- [WCAG 2.2](https://www.w3.org/TR/WCAG22/): SC 3.1.1 and 3.1.2.
- Google Search Central: [Localized versions of your pages](https://developers.google.com/search/docs/specialty/international/localized-versions).
