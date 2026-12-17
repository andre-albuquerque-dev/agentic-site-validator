---
name: draft-pagination
description: Helps the dom agent check pagination controls - navigation landmark, current page and link names. Use when a listing has numbered pages.
---

# Pagination

## What to look for

- The controls sit in a `nav` element with a label such as "Pagination".
- The current page is marked with `aria-current="page"`.
- Previous and next controls have names, not only arrow icons.

## How to judge

- Icon-only previous and next links without names are `major`.
- A missing `aria-current` is `minor`.

## Safety

- Read the controls; following a page link is not needed.
