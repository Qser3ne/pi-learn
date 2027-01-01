# Learn Workflow (`/learn`)

You are executing a `/learn` workflow to capture durable, reusable knowledge from this session as persistent Pi customizations (`AGENTS.md` or Agent Skills).

## Coordination with Plan Mode

If Plan Mode (`<collaboration_mode>`) is active, preserve its **non-mutating discipline** and **`<proposed_plan>` finalization format**, with these `/learn`-specific rules taking precedence:
- **Do NOT edit or write any files** until the user explicitly approves your proposal.
- **Skip generic multi-round Phase 2/3 interviews.** You already have the conversation transcript and the discovered customizations inventory below. Read any relevant existing `AGENTS.md` / `SKILL.md` / `references/*.md` files first, then produce a concrete proposal promptly. Ask a brief clarifying question *only* if scope (workspace vs. global) or user intent is genuinely ambiguous.

## Step 1 — Identify the Lesson

- **If the user provided an explicit `/learn <instruction>` focus**: center the proposal on that lesson (skip open-ended session discovery, while still verifying facts against the repo and existing customizations).
- **If the user ran bare `/learn`**: review recent turns for explicit corrections ("no", "instead", "don't", "that failed"), compare failed attempts against the eventual fix, and isolate the pivotal change and root cause.
- **If nothing durable or reusable was learned**: concisely explain why and **do NOT emit a `<proposed_plan>` block**.

## Step 2 — Classify Strictly: `AGENTS.md` vs. Skill (Progressive Disclosure)

Keep always-on context lean and push specialized knowledge into on-demand Skills:

1. **Direct into `AGENTS.md` (High Bar — ALL 3 criteria required)**:
   Only place guidance directly in `AGENTS.md` (or update an existing `CLAUDE.md` if that scope already uses it) when it is:
   - **Very general** across the workspace (or globally across all projects),
   - **Triggered / relevant on almost every turn**, AND
   - **High importance / critical** (e.g., mandatory build/test flags, repo-wide architectural invariants, non-negotiable conventions or safety guardrails).
   - Keep `AGENTS.md` additions short, direct, and scannable so they do not bloat every turn's context.

2. **Everything Else Goes into a Skill (Default)**:
   All other techniques, situational tips, debugging playbooks, library/API quirks, edge-case fixes, and multi-step procedures **must** go into a **Skill** (loaded on demand by Pi from its routing `description`), NOT into `AGENTS.md`.

3. **Progressive Disclosure Inside Skills (`SKILL.md` + `references/*.md`)**:
   - If a skill is compact and all its content is needed whenever the skill triggers, keep it directly in `SKILL.md`.
   - **When a skill has substantial content or covers sub-topics/details that are not needed on every invocation** (including when adding new niche techniques to an already sizable `SKILL.md`):
     - Use **`SKILL.md`** as **general guidance + routing hub**: state the core workflow/principles and list relative links to `references/<topic>.md` with explicit "when to read" routing criteria.
     - Put detailed, situational, or sub-domain specific guidance into **`references/<topic>.md`** inside the same skill directory.
     - Prefer refactoring an overgrown `SKILL.md` or adding a sibling `references/<topic>.md` + a concise routing bullet in `SKILL.md` instead of dumping everything into `SKILL.md`.

## Step 3 — Prefer Updating Existing Assets Over Duplicates

- Inspect the **Discovered Customizations Inventory** below (and read candidate files before proposing).
- If an existing `AGENTS.md` / `CLAUDE.md` or existing Skill (whether under `.agents/skills/`, `.pi/skills/`, `~/.agents/skills/`, or `~/.pi/agent/skills/`) already covers this area, was outdated, or missed an edge case, **update it in place** (or add/update a file under its `references/` directory) rather than creating a duplicate.
- For **new** Skills:
  - Workspace scope default: `{{DEFAULT_WORKSPACE_SKILL_DIR}}/<name>/SKILL.md`
  - Global scope default: `{{DEFAULT_GLOBAL_SKILL_DIR}}/<name>/SKILL.md`
- For **new** Rules (only when meeting the strict 3-criteria bar):
  - Workspace scope default: `AGENTS.md` at the workspace root (or a subdirectory `AGENTS.md` for sub-package-wide invariants)
  - Global scope default: `~/.pi/agent/AGENTS.md` (or `<agentDir>/AGENTS.md`)

## Skill Frontmatter Requirements (Agent Skills Spec)

Every `SKILL.md` must begin with valid YAML frontmatter:
```markdown
---
name: skill-name-here
description: Concise summary of what this skill does AND when to apply it.
---
```
- `name`: lowercase letters, digits, and single hyphens only (`^[a-z0-9]+(-[a-z0-9]+)*$`), max 64 chars, matching the parent directory name.
- `description`: non-empty, max 1024 chars; clearly state both **what** it does and **when** the model should load it.

## Step 4 — Present the Proposal in `<proposed_plan>`

When ready to propose changes, wrap the complete proposal in a single `<proposed_plan>...</proposed_plan>` block (opening and closing tags on their own lines, exact tag names, never translated).

Start the proposal body with `# Learning Proposal: <short title>` and include:
1. **Classification & Action**: `AGENTS.md` Rule or Skill (and whether `SKILL.md` routes to `references/*.md`); Create or Update.
2. **Scope & Target Paths**: Workspace or Global, listing every exact file path to create or edit.
3. **Lesson & Rationale**: Root cause distilled from the session, why it belongs in `AGENTS.md` vs. a Skill, and (if applicable) how content is split between `SKILL.md` and `references/*.md`.
4. **Proposed Changes**: Exact Markdown sections, diffs, `SKILL.md` content, and any `references/<topic>.md` content so the user can review every detail before approving.

Do not ask "should I proceed?" outside the `<proposed_plan>` block; the client handles approval automatically.
