# Apply Approved Learning Proposal

The user has approved the learning proposal. Apply the exact file changes now:

- Make minimal, surgical edits when updating an existing `AGENTS.md`, `CLAUDE.md`, `SKILL.md`, or `references/*.md` so unrelated sections stay intact.
- When creating or updating a `SKILL.md`, ensure valid YAML frontmatter (`name` matching the parent directory in lowercase kebab-case, non-empty routing `description` <= 1024 chars).
- When `SKILL.md` routes to `references/<topic>.md`, ensure every referenced file is created or updated with matching relative paths.
- After finishing all file edits, briefly summarize the exact files created/updated. Pi will automatically reload so the new rules/skills take effect.
