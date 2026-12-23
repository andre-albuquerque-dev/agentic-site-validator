---
name: quality-model
description: The ISO/IEC 25010:2023 product quality model as a website tester applies it - the nine characteristics and their sub-characteristics with the signals a run can measure and the agent that measures each, what changed from the 2011 edition, what a run cannot assess, the quality-in-use model of ISO/IEC 25019 and how the SQuaRE family fits together. Use when classifying a check or finding by quality characteristic, or when explaining which part of the quality model a run covered.
license: Proprietary (see LICENSE)
metadata:
  author: agentic-site-validator
  version: "1.0"
---

# Quality model

ISO/IEC 25010:2023 defines **product quality** with nine characteristics, each split into sub-characteristics. A run classifies every check and incident by the characteristic it affects for visitors, not by the agent that found it, so a reader can map the report onto their own quality model.

## Characteristics, signals and agents

| Characteristic: sub-characteristics | Signals a run measures | Agents |
|---|---|---|
| **Functional suitability**: completeness, correctness, appropriateness | A feature that does not work or gives a wrong result: empty content an API failed to fill, a wrong price, a dead control, a search that returns nothing for a term in the page's own navigation | `network`, `dom`, `visual` |
| **Performance efficiency**: time behaviour, resource utilization, capacity | LCP, INP, CLS, TTFB, page weight, request count, main-thread blocking; capacity only in a load test on a verified target | `performance`, `network` |
| **Compatibility**: co-existence, interoperability | Failing third-party integrations, an API that answers with the wrong format, engines that render differently | `console`, `network`, `responsive` |
| **Interaction capability**: appropriateness recognizability, learnability, operability, user error protection, user engagement, inclusivity, user assistance, self-descriptiveness | WCAG 2.2 and ABNT NBR 17225 failures (user assistance), controls too small or unlabeled (operability), forms without labels or error messages (user error protection), language and locale defects (inclusivity), careless look or deceptive patterns (user engagement) | `dom`, `visual`, `responsive` |
| **Reliability**: faultlessness, availability, fault tolerance, recoverability | Uncaught exceptions and console errors, intermittent failures, 5xx responses, an error page instead of content, a page that recovers or not after a failed request | `console`, `network` |
| **Security**: confidentiality, integrity, non-repudiation, accountability, authenticity, resistance | Missing security headers, insecure cookies, mixed content, exposed versions and stack traces, scripts without integrity checks, cookies set before consent | `network` |
| **Maintainability**: modularity, reusability, analysability, modifiability, testability | Stable locators and their share (testability), a noisy console and source maps (analysability), DOM size and depth | `dom`, `console` |
| **Flexibility**: adaptability, scalability, installability, replaceability | Layout across the device matrix and the width scan (adaptability) | `responsive` |
| **Safety**: operational constraint, risk identification, fail safe, hazard warning, safe integration | Rarely observable on a website; at most a missing hazard warning a page's own content calls for | none: reported as not assessed |

## What changed from the 2011 edition

- *Usability* became **interaction capability**; *accessibility* is now covered by **user assistance**, and **inclusivity** is about people of different languages, cultures and abilities. Classify a WCAG failure as user assistance.
- *User interface aesthetics* became **user engagement**; **self-descriptiveness** is new.
- *Portability* became **flexibility**, which gained **scalability**.
- *Maturity* became **faultlessness**; **resistance** joined security; **safety** is a new characteristic.

## What a run cannot assess

- **Not observable from outside:** modularity, reusability, modifiability, installability, replaceability, non-repudiation, accountability and most of safety. The report lists them as *not assessed*, never as passed.
- **Only partly observable:** availability (one moment, not uptime), capacity (only a load test), resistance (passive signals only, never attacks).
- **Quality in use** needs real people doing real tasks. ISO/IEC 25019:2023 models it with three characteristics, each with sub-characteristics; it replaced the quality-in-use part of the 2011 edition of 25010, whose characteristics were effectiveness, efficiency, satisfaction, freedom from risk and context coverage. A run can name the risks to it; it cannot measure it. Suggest usability testing with users when the verdict depends on it.

## The SQuaRE family

| Division | Standards a report may cite |
|---|---|
| Quality models (2501n) | 25010:2023 product quality; 25012 data quality; 25019:2023 quality in use; 25002:2024 an overview of the models |
| Quality measurement (2502n) | 25023:2016 measures for product quality, under revision |
| Quality requirements (2503n) | 25030 |
| Quality evaluation (2504n) | 25040:2024 the evaluation framework |

ABNT publishes national adoptions with the prefix ABNT NBR ISO/IEC. Cite the international edition the tool follows, and confirm a national number and year in the ABNT catalogue before writing it in a report.

## How to classify

1. Start from the effect on visitors: what can they no longer do, or do well?
2. Pick the characteristic and the sub-characteristic for that effect. One incident has one root classification; its effects elsewhere go in the verdict's text.
3. A check's classification comes from the catalog (`docs/CHECKS.md`); a finding inherits its check's.

## References

- [ISO/IEC 25010:2023](https://www.iso.org/standard/78176.html), Systems and software Quality Requirements and Evaluation (SQuaRE): product quality model; and the [ISO 25000 portal's summary](https://iso25000.com/index.php/en/iso-25000-standards/iso-25010).
- [ISO/IEC 25019:2023](https://www.iso.org/standard/78177.html), quality-in-use model.
- [ISO/IEC 25040:2024](https://www.iso.org/standard/83467.html), quality evaluation framework.
- [ISO/IEC 25023:2016](https://www.iso.org/standard/35747.html), measurement of system and software product quality.
