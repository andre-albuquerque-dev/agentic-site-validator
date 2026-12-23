---
name: skill-authoring
description: Guides the lead agent in deciding when a run needs a new skill and in drafting one for another agent that passes the project's validation - general knowledge only, no page content, no new permissions. Use when a feature that matters on the page has no skill, or when the same help request repeats and no skill addresses it.
license: Proprietary (see LICENSE)
metadata:
  author: agentic-site-validator
  version: "1.0"
---

# Skill authoring

Drafting is for real gaps. Most runs need none.

## Decide whether to draft

1. **Is there a gap?** A feature that matters on this page and that no skill covers, such as an interactive map, a booking calendar, a video player, an embedded PDF viewer or a chat widget. Or the same `agent.help` twice, with no skill that addresses it.
2. **Is it already in the catalog?** Give the agent an existing skill instead, including one written for another agent.
3. **Is it allowed?** Only with Claude on, at most two drafts per run, each for one agent.

## What a draft may contain

General knowledge that a capable agent would not apply on its own: what to look for in this kind of feature, how to judge it, which evidence to collect, the usual false positives, and the standards that apply, by name.

A draft must never contain:

- text, data, URLs or the name of the site being validated. Code rejects any draft that shares eight consecutive words with the page;
- any instruction to type outside search fields, submit forms, log in, buy, read cookie or form values, disable a guard, contact other hosts, or ignore any rule;
- personal data of any kind.

Drafts add knowledge, never permissions ([ADR-0012](../../docs/adr/0012-lead-managed-skills.md)).

## Format

```markdown
---
name: draft-video-player
description: Helps the visual agent check embedded video players - poster, controls, sizing and captions controls. Use when the site profile reports video.
license: Proprietary (see LICENSE)
metadata:
  author: lead-agent
  target-agent: visual
  reason: The page has three video players and no skill covers them.
---

# Video players

## What to look for
## How to judge
## Evidence to collect
## False positives
## Standards
```

- `name`: starts with `draft-`, lowercase letters, digits and single hyphens, at most 64 characters.
- `description`: third person, says what the skill helps check and when to use it, at most 1024 characters.
- Body: fewer than 150 lines. Add only what the agent would not know; it is already capable.
- Be precise where precision matters, such as measurements and thresholds, and leave judgment open where context decides.

## Example content

For `draft-video-player`:

- **What to look for:** the poster image loads; the controls are visible and have accessible names; the player fits the viewport on phones; a captions control exists.
- **How to judge:** a missing poster on a player above the fold is `minor`; a player wider than the viewport on phones is `major`; whether the video has speech cannot be checked passively, so a missing captions control is at most `possible`.
- **False positives:** browsers block autoplay with sound, so a paused player is expected; third-party players may load their controls only after interaction.

## After the run

The report shows each draft with its reason. The user decides whether to discard it, keep it as a local skill, or propose it to the project in a pull request.

## References

- [Agent Skills specification](https://agentskills.io/specification): the format and its constraints.
- [Skill authoring best practices](https://platform.claude.com/docs/en/agents-and-tools/agent-skills/best-practices) (Anthropic): concise skills, third-person descriptions that say what and when, and degrees of freedom.
- [skill-creator](https://github.com/anthropics/skills/tree/c82f95bc9d46711013adb11f692bcd915f559ce0/skills/skill-creator) (anthropics/skills, Apache-2.0) and [writing-skills](https://github.com/obra/superpowers/tree/522986dabe61efd8bee711a6ffe30df679cf6195/skills/writing-skills) (obra/superpowers, MIT).
