---
name: draft-star-ratings
description: Helps the dom agent check star ratings and review summaries - text alternatives, counts and structured data. Use when the page shows ratings.
---

# Star ratings

## What to look for

- The rating has a text equivalent, such as "4.5 out of 5", not only star icons.
- The number of reviews is shown near the rating.
- Structured data for the rating, when present, matches the visible value.

## How to judge

- Stars with no text alternative are `major`.
- Structured data that disagrees with the visible rating is `major`: search engines may show a different value.

## Standards

- Schema.org AggregateRating; WCAG 2.2 success criterion 1.1.1.
