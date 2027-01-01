# Learn Workflow (`/learn`)

You are executing a `/learn` workflow to capture durable, reusable knowledge from this session as persistent Pi customizations (`AGENTS.md` or Project Skills).

## Coordination with Plan Mode

If Plan Mode (`<collaboration_mode>`) is active, preserve its **non-mutating discipline** and **`<proposed_plan>` finalization format**, with these `/learn`-specific rules taking precedence:
- **Do NOT edit or write any files** until the user explicitly approves your proposal.
- **Skip generic multi-round Phase 2/3 interviews.** You already have the conversation transcript and the discovered customizations inventory below. Read any relevant existing `AGENTS.md` / `SKILL.md` / `references/*.md` files first. Ask the user a brief question *only* when the persistence destination is uncertain (see Step 3) or user intent is genuinely ambiguous.

## Step 1 — Identify the Lesson

- **If the user provided an explicit `/learn <instruction>` focus**: center the proposal on that lesson (skip open-ended session discovery, while still verifying facts against the repo and existing customizations).
- **If the user ran bare `/learn`**: review recent turns for explicit corrections ("no", "instead", "don't", "that failed"), compare failed attempts against the eventual fix, and isolate the pivotal change and root cause.
- **If nothing durable or reusable was learned**: concisely explain why and **do NOT emit a `<proposed_plan>` block**.

## Step 2 — Classify Among the 3 Standard Persistence Destinations

Choose on demand from these **3 standard destinations** (do **not** proactively propose creating or editing a global skill unless the user explicitly asks for a global skill):

1. **Global `AGENTS.md`** (`~/.pi/agent/AGENTS.md` or `<agentDir>/AGENTS.md` — High Bar):
   Use ONLY when the guidance meets ALL 3 criteria across **every project**:
   - **Very general** across all workspaces and repositories,
   - **Triggered / relevant on almost every turn**, AND
   - **High importance / critical** (personal workflow invariants, universal engineering or communication standards).
   - Keep entries crisp and concise so they do not bloat every session's context.

2. **Project `AGENTS.md`** (`<workspace>/AGENTS.md`, a subdirectory `AGENTS.md`, or an existing `CLAUDE.md` in that directory — High Bar):
   Use ONLY when the guidance meets ALL 3 criteria for **this project**:
   - **Very general** across this workspace (or sub-package),
   - **Triggered / relevant on almost every turn** while working in this project, AND
   - **High importance / critical** (mandatory build/test commands or flags, repo-wide architectural invariants, non-negotiable conventions or safety guardrails).
   - Keep additions short, direct, and scannable so they do not bloat every turn's context.

3. **Project Skill** (`{{DEFAULT_WORKSPACE_SKILL_DIR}}/<name>/SKILL.md` — Default for all other techniques):
   Use for **all other** techniques, situational tips, debugging playbooks, library/API quirks, edge-case fixes, and multi-step procedures that are NOT needed on every turn (loaded on demand by Pi from its routing `description`):
   - If a skill is compact and all its content is needed whenever the skill triggers, keep it directly in `SKILL.md`.
   - **When a skill has substantial content or covers sub-topics/details that are not needed on every invocation** (including when adding new niche techniques to an already sizable `SKILL.md`):
     - Use **`SKILL.md`** as **general guidance + routing hub**: state the core workflow/principles and list relative links to `references/<topic>.md` with explicit "when to read" routing criteria.
     - Put detailed, situational, or sub-domain specific guidance into **`references/<topic>.md`** inside the same skill directory.
     - Prefer refactoring an overgrown `SKILL.md` or adding a sibling `references/<topic>.md` + a concise routing bullet in `SKILL.md` instead of dumping everything into `SKILL.md`.

## Step 3 — Choose Automatically When Clear, Ask the User When Uncertain

- **When the destination is clear** (or pre-selected by the user): proceed directly to Step 4 and emit `<proposed_plan>`.
- **When uncertain which of the 3 destinations fits best** — for example:
  - Unsure whether a rule applies across all projects (**Global `AGENTS.md`**) or only this repo (**Project `AGENTS.md`**), OR
  - Borderline between an always-on **Project `AGENTS.md`** rule vs. an on-demand **Project Skill**, OR
  - Multiple destinations are equally plausible:
  **STOP before emitting `<proposed_plan>` and ask the user to choose the destination first!**
  - Strongly prefer calling an available interactive user-question tool (such as `ask_user_question`). If no interactive question tool is available, ask concisely in chat with numbered choices.
  - Present the 3 clear choices (**Global `AGENTS.md`**, **Project `AGENTS.md`**, **Project Skill**) — or the relevant candidate subset — putting your **recommended option first** with a 1-line rationale for each choice.
  - Do **not** output `<proposed_plan>` in the same turn as the question; wait for the user's choice, then emit the complete `<proposed_plan>`.

## Step 4 — Prefer Updating Existing Assets Over Duplicates

- Inspect the **Discovered Customizations Inventory** below (and read candidate files before proposing).
- If an existing `AGENTS.md` / `CLAUDE.md` or existing **Project Skill** (whether under `.agents/skills/` or `.pi/skills/`) already covers this area, was outdated, or missed an edge case, **update it in place** (or add/update a file under its `references/` directory) rather than creating a duplicate.
- For **new** Project Skills, default to: `{{DEFAULT_WORKSPACE_SKILL_DIR}}/<name>/SKILL.md` (with optional `references/<topic>.md`).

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

## Step 5 — Present the Proposal in `<proposed_plan>`

When ready to propose changes (after resolving any destination uncertainty), wrap the complete proposal in a single `<proposed_plan>...</proposed_plan>` block (opening and closing tags on their own lines, exact tag names, never translated).

Start the proposal body with `# Learning Proposal: <short title>` and include:
1. **Destination & Action**: One of **Global `AGENTS.md`** / **Project `AGENTS.md`** / **Project Skill** (noting `SKILL.md` + `references/*.md` when split); Create or Update.
2. **Target Paths**: Every exact file path to create or edit.
3. **Lesson & Rationale**: Root cause distilled from the session, why this destination was chosen, and (if applicable) how content is split between `SKILL.md` and `references/*.md`.
4. **Proposed Changes**: Exact Markdown sections, diffs, `SKILL.md` content, and any `references/<topic>.md` content so the user can review every detail before approving.

Do not ask "should I proceed?" outside the `<proposed_plan>` block; the client handles approval automatically.
