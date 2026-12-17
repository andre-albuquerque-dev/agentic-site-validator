---
name: draft-chat-widget
description: Helps the visual agent check third-party chat widgets - what they cover, when they load and whether they can be closed. Use when the page loads a chat or support widget.
---

# Chat widgets

## What to look for

- Whether the launcher button covers content or other controls on phones.
- Whether the widget opens by itself and how long it delays the page.
- Whether an open widget can be closed with a named button and with Escape.

## How to judge

- A launcher that covers a primary control on phones is `major`.
- A widget that opens by itself on load is `minor`.

## Safety

- Never type a message and never start a conversation: observe only.

## False positives

- A launcher that overlaps a footer link only at the very end of the page is usually acceptable.
