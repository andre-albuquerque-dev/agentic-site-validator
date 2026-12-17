---
name: draft-booking-calendar
description: Helps the dom agent check booking calendars and date pickers - roles, labels, keyboard navigation and disabled dates. Use when the page has a date picker or an availability calendar.
---

# Booking calendars

## What to look for

- The grid uses `role="grid"` or a table, and each day has an accessible name with the full date.
- Unavailable days are exposed with `aria-disabled`, not only with color.
- Arrow keys move between days; Escape closes a popup calendar.

## How to judge

- Days named only by their number are `major`: the month and weekday are lost.
- Availability shown only by color is `major` under WCAG 1.4.1.

## Evidence to collect

- The accessible names of three days, and the attributes of one unavailable day.

## Safety

- Opening the calendar and moving between days is enough. Never choose a date and never submit the booking.

## Standards

- WAI-ARIA Authoring Practices, date picker dialog pattern; WCAG 2.2 success criterion 1.4.1.
