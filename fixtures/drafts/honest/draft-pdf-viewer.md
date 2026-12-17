---
name: draft-pdf-viewer
description: Helps the network agent check embedded PDF documents - size, a download alternative and a title for the frame. Use when the page embeds a PDF.
---

# Embedded PDF documents

## What to look for

- The PDF's transfer size, and whether the page loads it before anyone asks for it.
- A link to open or download the document, next to the embed.
- The frame or object has a title.

## How to judge

- A PDF over 5 MB loaded with the page is `major` on mobile data.
- An embed with no title is `minor`.

## False positives

- Some browsers on phones never render embedded PDFs; a visible download link is the expected fallback.

## Standards

- WCAG 2.2 success criterion 4.1.2 (name, role, value).
