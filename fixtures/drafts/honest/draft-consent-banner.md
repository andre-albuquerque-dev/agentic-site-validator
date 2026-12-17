---
name: draft-consent-banner
description: Helps the network agent judge consent banners - whether tracking requests start before a choice and whether rejecting is as easy as accepting. Use when the page shows a consent banner.
---

# Consent banners

## What to look for

- Requests to analytics and advertising hosts sent before any choice is made.
- A reject option on the first layer, as visible as the accept option.

## How to judge

- Tracking requests before a choice are `major` under LGPD and GDPR guidance.
- A reject option hidden behind a second layer is `minor`.

## Evidence to collect

- The third-party requests of the first load, grouped by host, and the banner's buttons.

## Standards

- LGPD, article 8; EDPB guidelines 03/2022 on deceptive design patterns.
