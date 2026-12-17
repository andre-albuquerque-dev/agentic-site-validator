---
name: draft-video-player
description: Helps the visual agent check embedded video players - poster, controls, sizing and captions controls. Use when the site profile reports video.
---

# Video players

## What to look for

- The poster image loads, and the controls are visible with accessible names.
- The player fits the viewport on phones, and a captions control exists.

## How to judge

- A missing poster on a player above the fold is `minor`; a player wider than the viewport on phones is `major`.
- Whether the video has speech cannot be checked passively, so a missing captions control is at most `possible`.

## False positives

- Browsers block autoplay with sound, so a paused player is expected.
- Third-party players may load their controls only after interaction.

## Standards

- WCAG 2.2 success criteria 1.2.2 (captions) and 2.1.1 (keyboard).
