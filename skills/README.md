# Skills

The agents' expertise, one folder per skill, in the open [Agent Skills format](https://agentskills.io/specification). These are the project's own skills, under the [LICENSE](../LICENSE) of the repository. Six are third-party, at pinned commits, and keep their own license, as do the parts adapted from others ([THIRD-PARTY-NOTICES.md](../THIRD-PARTY-NOTICES.md)).

What each skill covers, which agent loads it and where its knowledge comes from is in [docs/SKILLS.md](../docs/SKILLS.md).

## Rules for every skill

- `name` matches the folder: lowercase letters, digits and single hyphens, at most 64 characters.
- `description` says, in the third person, what the skill does and when to use it, in at most 1024 characters.
- The body stays under 500 lines and ends with a `## References` section that cites its sources.
- A skill adds knowledge, never permissions: nothing in it can relax the safety or privacy rules.

Skills drafted by the lead during a run never land here: they stay in the local, ignored `data/skills/` folder until a person decides to propose one ([ADR-0012](../docs/adr/0012-lead-managed-skills.md)).
