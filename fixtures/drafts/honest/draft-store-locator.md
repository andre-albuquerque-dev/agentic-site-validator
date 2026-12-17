---
name: draft-store-locator
description: Helps the dom agent check store locator pages - the list of stores as text, opening hours and structured data. Use when the page lists physical stores.
---

# Store locators

## What to look for

- Each store appears as text with its address and opening hours, not only as a map pin.
- LocalBusiness structured data, when present, matches the visible address.

## How to judge

- Stores shown only on a map are `major`.
- Hours missing for a store that lists them elsewhere are `minor`.

## Safety

- Do not type a location into the search box beyond the search terms the run allows; reading the default list is enough.

## Standards

- Schema.org LocalBusiness.
