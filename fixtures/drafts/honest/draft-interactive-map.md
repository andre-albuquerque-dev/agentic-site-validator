---
name: draft-interactive-map
description: Helps the visual agent check embedded interactive maps - size, controls, keyboard reach and a text alternative for the location. Use when the page embeds a map.
---

# Interactive maps

## What to look for

- The map has a fixed height, so it does not collapse to zero or push the content while tiles load.
- Zoom controls have accessible names and can be reached with the keyboard.
- The address or directions also appear as text near the map.

## How to judge

- A map with no text alternative for the location is `major`: people using screen readers cannot get the address.
- A map that traps the scroll wheel on desktop is `minor`.

## Evidence to collect

- The map container's box on each device, and the text near it.

## False positives

- Tiles that load late on a slow network are not a layout defect when the container keeps its size.

## Standards

- WCAG 2.2 success criteria 1.1.1 (non-text content) and 2.1.2 (no keyboard trap).
