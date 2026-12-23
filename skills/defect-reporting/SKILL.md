---
name: defect-reporting
description: Turns verified observations into findings a site's team can act on, with a clear title, expected and actual results, an oracle, impact, evidence, steps to reproduce and a calibrated severity. Use when writing, merging or reviewing findings, incidents or the verdict.
license: Proprietary (see LICENSE)
metadata:
  author: agentic-site-validator
  version: "1.0"
---

# Defect reporting

A good finding lets someone who was not there understand the problem, reproduce it and decide what to do, in one read.

## Anatomy of a finding

| Part | Content |
|---|---|
| Title | What is wrong, where, and under which condition: "Product images fail to load in the listing grid on all devices (3 of 24 cards)" |
| Actual and expected | What happens, what should happen, and the oracle that says why: a standard, an inconsistency or a skill rule |
| Impact | Who is affected (every visitor, phone users, keyboard users, search engines) and which part of the page's purpose suffers |
| Evidence | As `evidence-and-reproduction` defines it |
| Reproduction | Steps, environment (device, engine, viewport) and rate |
| Recommendation | A specific fix. Use the site's stack only when evidence shows it; otherwise describe the fix in terms of the standard |
| References | WCAG, MDN, web.dev, HTTP or the skill that defines the check |

## Severity

Severity is the impact on users if the finding is true. Decide it independently of confidence.

| Severity | Definition | Examples |
|---|---|---|
| `critical` | The page fails its main purpose for most visitors, or exposes them to harm | Main content replaced by an error; the page unusable on all phones; a private key or personal data exposed |
| `major` | A main feature, or a significant group of users, is affected | Broken product images; overflow on phones; an uncaught exception that breaks a feature; poor LCP; fields without labels |
| `minor` | Limited or cosmetic impact, or an easy workaround exists | A broken decorative icon; a missing security header; an uncompressed small file |
| `info` | An observation or best practice without demonstrated impact | A locator that relies on text; an unused preconnect |

Raise severity when the defect sits on the page's main task, such as the price on a product page. Lower it when only a third-party widget is affected and the page still works.

## Severity, confidence and priority

- **Severity:** the impact if true.
- **Confidence:** the strength of the evidence (`confirmed`, `likely`, `possible`).
- **Priority:** the order of fixing, set by the judge from severity, reach, the page's purpose and confidence.

Never inflate severity to raise priority, and never raise confidence because the impact is high.

## One finding per root cause

- Many instances of the same defect make one finding, with the count and up to five examples.
- The same symptom with different causes makes separate findings.
- When your finding is caused by another agent's evidence, link to it. The lead merges them into one incident.

## Language

- Plain, neutral and specific. Name the defect, never a person or a team.
- Numbers always have units and say how they were measured.
- Label inferences: "Likely cause: the image URLs for these products use a different size suffix."
- Avoid absolutes such as "never" or "always" unless the evidence covers every case.

## Example

> **Product images fail to load in the listing grid on all devices (3 of 24 cards)**
> Actual: three product cards show an empty image box; their image requests return 404 (board: req-41, req-44, req-52). Expected: every card shows its product photo. Oracle: consistency with the other 21 cards. Impact: shoppers cannot see three products. Reproduced on 2 of 2 loads, on desktop and both phones.
> Recommendation: check how image URLs are generated for these products. Likely cause: their paths use a size suffix that the other cards do not.
> Severity `major`, confidence `confirmed`.

## References

- [FEW HICCUPPS](https://developsense.com/blog/2012/07/few-hiccupps), Michael Bolton: consistency oracles for deciding that something is a problem.
- [ISO/IEC 25010:2023](https://www.iso.org/standard/78176.html): product quality characteristics, used to relate findings to quality.
