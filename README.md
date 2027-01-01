# pi-learn

Antigravity-inspired `/learn` extension for [Pi](https://pi.dev), designed to work seamlessly with [`pi-q3-plan`](https://github.com/Qser3ne/pi-q3-plan) and also run standalone.

Capture hard-won fixes, corrections, and reusable workflows from the current session and persist them as lean `AGENTS.md` rules or progressive-disclosure Agent Skills (`SKILL.md` + `references/*.md`) — always proposed and approved before writing, then automatically reloaded into the active session.

## Features

- **`/learn` & `/learn <instruction>`**:
  - Run bare `/learn` to reflect on recent session corrections, failed attempts, and root causes.
  - Run `/learn <instruction>` to target a specific lesson directly.
- **Automatic `pi-q3-plan` integration**:
  - Automatically detects `pi-q3-plan`'s `/plan` command and delegates into Plan Mode (reusing the `(Plan mode)` footer badge, accent border, Plan thinking level, `<proposed_plan>` card rendering, and 3-choice approval sheet — including fresh-session handoff).
  - Gracefully falls back to standalone mode (built-in card rendering + approval sheet) when `pi-q3-plan` is not installed.
- **3 standard persistence destinations + ask-when-uncertain**:
  1. **Global `AGENTS.md`** (`~/.pi/agent/AGENTS.md`): cross-project universal, almost-every-turn, high-importance guidance.
  2. **Project `AGENTS.md`** (`<workspace>/AGENTS.md`, or existing `CLAUDE.md`): project-wide universal, almost-every-turn, high-importance guidance.
  3. **Project Skill** (`.agents/skills/<name>/SKILL.md`, updating `.pi/skills/` in place if already present): default home for all other techniques, debugging playbooks, and multi-step workflows. When a skill grows large or covers situational sub-topics, `SKILL.md` acts as general guidance + routing hub pointing to `references/<topic>.md`.
  - Automatically chooses the destination when clear; **asks the user to pick among the 3 destinations first** (preferring interactive question tools like `ask_user_question`) whenever uncertain before emitting `<proposed_plan>`.
- **Update-first inventory discovery**:
  - Scans workspace and global `AGENTS.md` / `CLAUDE.md` plus existing skills (`.agents/skills/`, `.pi/skills/`, `~/.agents/skills/`, `~/.pi/agent/skills/`), including each `SKILL.md`'s line count and existing `references/*.md` files.
- **Write protection before approval + live `SKILL.md` validation + auto `/reload`**:
  - Blocks `write`/`edit` tool calls while proposing (without changing tool schemas, keeping prompt caches stable).
  - Validates written `SKILL.md` YAML frontmatter (`name`, `description`, directory-name match) and `references/` links during apply.
  - Automatically runs `ctx.reload()` once edits finish so new rules and skills activate immediately in the current session.

## Installation

Install via Pi:

```bash
pi install git:github.com/Qser3ne/pi-learn
```

Or test locally without installing:

```bash
pi -e ./pi-learn
```

## Usage

| Command | Description |
| --- | --- |
| `/learn` | Reflect on the recent session and propose durable rules or skills |
| `/learn <instruction>` | Capture a specific lesson directly |
| `/learn --target <global-agents\|project-agents\|project-skill> [instruction]` | Pre-select one of the 3 persistence destinations directly |
| `/learn --ask [instruction]` | Force asking which of the 3 destinations to use before proposing |
| `/learn status` | Show current workflow phase, `pi-q3-plan` detection, config, and discovered rules/skills |
| `/learn cancel` | Cancel the active `/learn` workflow and return to idle |
| `/learn config` | Inspect current `pi-learn` configuration |
| `/learn config autoReload on\|off` | Toggle automatic `ctx.reload()` after applying changes |
| `/learn config blockWrites on\|off` | Toggle write protection during the proposal phase |

## Configuration

`~/.pi/agent/pi-learn.json`:

```json
{
  "autoReload": true,
  "defaultWorkspaceSkillDir": ".agents/skills",
  "defaultGlobalSkillDir": "~/.agents/skills",
  "blockWritesWhileProposing": true
}
```

## Prompt Overrides

Prompts are loaded dynamically on each turn and can be overridden without being lost on update:

- Bundled defaults:
  - `prompts/learn.md`
  - `prompts/learn-apply.md`
- Optional user overrides:
  - `~/.pi/agent/pi-learn/learn.md`
  - `~/.pi/agent/pi-learn/learn-apply.md`

## Development

```bash
npm install
npm run typecheck
npm test
```
