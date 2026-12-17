---
name: draft-breadcrumbs
description: Helps the dom agent check breadcrumb trails - landmark, order, current item and structured data. Use when the page shows a breadcrumb.
---

# Breadcrumbs

## What to look for

- A `nav` with a label such as "Breadcrumb", an ordered list and the current item marked with `aria-current`.
- BreadcrumbList structured data, when present, in the same order as the visible trail.

## How to judge

- A trail out of order with its structured data is `minor`.
- Separators read aloud as text are `minor`.

## Standards

- WAI-ARIA Authoring Practices, breadcrumb pattern; Schema.org BreadcrumbList.
