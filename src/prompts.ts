import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { getAgentDir } from "@earendil-works/pi-coding-agent";
import { DEFAULT_LEARN_CONFIG } from "./config.ts";
import { formatInventoryMarkdown } from "./inventory.ts";
import {
  USER_PROMPTS_SUBDIR,
  type CustomizationInventory,
  type LearnConfig,
  type LearnTarget,
} from "./types.ts";

export type LearnPromptName = "learn" | "learn-apply";

const BUNDLED_PROMPTS_DIR = fileURLToPath(new URL("../prompts/", import.meta.url));

export function resolveBundledPromptPath(name: LearnPromptName): string {
  return join(BUNDLED_PROMPTS_DIR, `${name}.md`);
}

export function resolveUserPromptPath(
  name: LearnPromptName,
  agentDir: string = getAgentDir(),
): string {
  return join(agentDir, USER_PROMPTS_SUBDIR, `${name}.md`);
}

function readNonEmptyFile(filePath: string): string | undefined {
  try {
    const content = readFileSync(filePath, "utf8").trim();
    return content.length > 0 ? content : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Load a `/learn` prompt from disk.
 * Checks `<agentDir>/pi-learn/<name>.md` first so user customizations survive `pi update`,
 * falling back to the extension's bundled `prompts/<name>.md`.
 */
export function loadPrompt(name: LearnPromptName, agentDir: string = getAgentDir()): string {
  const userOverride = readNonEmptyFile(resolveUserPromptPath(name, agentDir));
  if (userOverride !== undefined) {
    return userOverride;
  }
  return readFileSync(resolveBundledPromptPath(name), "utf8").trim();
}

export function loadLearnPrompt(agentDir?: string): string {
  return loadPrompt("learn", agentDir);
}

export function loadLearnApplyPrompt(agentDir?: string): string {
  return loadPrompt("learn-apply", agentDir);
}

export interface BuildLearnWorkflowPromptOptions {
  instruction?: string;
  targetHint?: LearnTarget;
  forceAskTarget?: boolean;
  inventory: CustomizationInventory;
  config?: LearnConfig;
  delegatedToPlan: boolean;
  agentDir?: string;
  homeDir?: string;
}

const TARGET_LABEL: Record<LearnTarget, string> = {
  "global-agents": "Global AGENTS.md (~/.pi/agent/AGENTS.md)",
  "project-agents": "Project AGENTS.md (<workspace>/AGENTS.md)",
  "project-skill": "Project Skill (<workspace>/.agents/skills/<name>/SKILL.md)",
};

export function buildLearnWorkflowPrompt(options: BuildLearnWorkflowPromptOptions): string {
  const config = options.config ?? DEFAULT_LEARN_CONFIG;
  const template = loadLearnPrompt(options.agentDir)
    .replaceAll("{{DEFAULT_WORKSPACE_SKILL_DIR}}", config.defaultWorkspaceSkillDir)
    .replaceAll("{{DEFAULT_GLOBAL_SKILL_DIR}}", config.defaultGlobalSkillDir);

  const sections: string[] = [template];

  if (!options.delegatedToPlan) {
    sections.push(
      [
        "## Standalone Mode Notice",
        "",
        "Plan Mode is not active via a separate extension; you MUST still remain strictly non-mutating until the user approves your `<proposed_plan>` block.",
      ].join("\n"),
    );
  }

  if (options.targetHint) {
    sections.push(
      [
        "## Pre-Selected Target Destination",
        "",
        `The user explicitly selected the target destination: **${TARGET_LABEL[options.targetHint]}** (\`${options.targetHint}\`). Do not ask the user to choose the destination again; prepare the proposal directly for this destination.`,
      ].join("\n"),
    );
  } else if (options.forceAskTarget) {
    sections.push(
      [
        "## Mandatory Destination Confirmation",
        "",
        "The user passed `--ask` and explicitly wants to choose the persistence destination before seeing a proposal. Ask the user to pick among **Global `AGENTS.md`**, **Project `AGENTS.md`**, and **Project Skill** (preferring an interactive user-question tool if available) BEFORE emitting `<proposed_plan>`.",
      ].join("\n"),
    );
  }

  if (options.instruction && options.instruction.trim().length > 0) {
    sections.push(
      [
        "## Explicit User Lesson Focus",
        "",
        `The user explicitly requested capturing this lesson: ${options.instruction.trim()}`,
      ].join("\n"),
    );
  }

  sections.push(formatInventoryMarkdown(options.inventory, config, options.homeDir ?? homedir()));

  return sections.join("\n\n");
}

/**
 * Build the short, user-visible trigger message dispatched by `/learn`.
 * Always starts with `[learn]` so delegating to `/plan [learn] ...` can never
 * collide with `pi-q3-plan` subcommands such as `thinking` or `__implement_fresh`.
 */
export function buildLearnTriggerMessage(instruction?: string): string {
  const trimmed = instruction?.trim();
  if (trimmed && trimmed.length > 0) {
    return `[learn] Capture this lesson as a durable rule or skill: ${trimmed}`;
  }
  return "[learn] Reflect on this session and propose durable rules or skills.";
}

export function wrapLearnWorkflowMessage(promptText: string): string {
  return `<learn_workflow>\n${promptText.trim()}\n</learn_workflow>`;
}
