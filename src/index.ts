import { homedir } from "node:os";
import {
  isToolCallEventType,
  type ExtensionAPI,
  type ExtensionCommandContext,
  type ExtensionContext,
  type SlashCommandInfo,
} from "@earendil-works/pi-coding-agent";
import type { AutocompleteItem } from "@earendil-works/pi-tui";
import { promptStandaloneLearnApproval } from "./approval-ui.ts";
import {
  formatDisplayPath,
  loadLearnConfig,
  resolveConfiguredPath,
  saveLearnConfig,
} from "./config.ts";
import { discoverCustomizationInventory } from "./inventory.ts";
import { extractProposal, transformLearningProposalMarkdown } from "./proposal-parser.ts";
import {
  buildLearnTriggerMessage,
  buildLearnWorkflowPrompt,
  loadLearnApplyPrompt,
  wrapLearnWorkflowMessage,
} from "./prompts.ts";
import { isSkillFilePath, validateSkillFile } from "./skill-validator.ts";
import {
  createDefaultState,
  findLatestAssistantEntry,
  findLatestDeliveredLearnPhase,
  findLatestPlanMode,
  isFreshLearnHandoffPrompt,
  isImplementApprovalPrompt,
  isLearnTarget,
  reconstructLearnState,
  supportsMidConvoSystemMessages,
} from "./state.ts";
import {
  INTERNAL_RELOAD_ARG,
  LEARN_TARGETS,
  PLAN_IMPLEMENT_MESSAGE,
  STATE_ENTRY_TYPE,
  WORKFLOW_MESSAGE_TYPE,
  type LearnTarget,
  type PersistedLearnState,
  type WorkflowMessageDetails,
} from "./types.ts";

export interface CreateLearnExtensionOptions {
  agentDir?: string;
  homeDir?: string;
}

const LEARN_WORKFLOW_SECTION_KEY = "learn_workflow";

const CONFIG_SUBCOMMAND_PATTERN =
  /^config(?:\s+(autoReload|auto-reload|blockWrites|block-writes|workspaceSkillDir|workspace-skill-dir|globalSkillDir|global-skill-dir)(?:\s+(.+))?)?$/i;

export interface ParsedLearnArgs {
  targetHint?: LearnTarget;
  forceAskTarget?: boolean;
  instruction?: string;
  error?: string;
}

export function parseLearnCommandArgs(rawArgs: string): ParsedLearnArgs {
  let remaining = rawArgs.trim();
  let targetHint: LearnTarget | undefined;
  let forceAskTarget: boolean | undefined;

  while (remaining.length > 0) {
    const askMatch = /^--ask(?:\s+([\s\S]*))?$/.exec(remaining);
    if (askMatch) {
      forceAskTarget = true;
      remaining = (askMatch[1] ?? "").trim();
      continue;
    }

    const targetEqMatch = /^(?:--target|-t)=([^\s]+)(?:\s+([\s\S]*))?$/.exec(remaining);
    if (targetEqMatch) {
      const candidate = targetEqMatch[1]!.toLowerCase();
      if (!isLearnTarget(candidate)) {
        return {
          error: `Invalid --target "${targetEqMatch[1]}". Valid targets: ${LEARN_TARGETS.join(", ")}`,
        };
      }
      targetHint = candidate;
      remaining = (targetEqMatch[2] ?? "").trim();
      continue;
    }

    const targetSpaceMatch = /^(?:--target|-t)(?:\s+([^\s]+))?(?:\s+([\s\S]*))?$/.exec(remaining);
    if (targetSpaceMatch) {
      const candidate = targetSpaceMatch[1]?.toLowerCase();
      if (!candidate) {
        return {
          error: `Missing value for --target. Valid targets: ${LEARN_TARGETS.join(", ")}`,
        };
      }
      if (!isLearnTarget(candidate)) {
        return {
          error: `Invalid --target "${targetSpaceMatch[1]}". Valid targets: ${LEARN_TARGETS.join(", ")}`,
        };
      }
      targetHint = candidate;
      remaining = (targetSpaceMatch[2] ?? "").trim();
      continue;
    }

    break;
  }

  return {
    ...(targetHint ? { targetHint } : {}),
    ...(forceAskTarget && !targetHint ? { forceAskTarget: true } : {}),
    ...(remaining.length > 0 ? { instruction: remaining } : {}),
  };
}

function hasPlanExtensionCommand(commands: readonly SlashCommandInfo[]): boolean {
  return commands.some((cmd) => cmd.name === "plan" && cmd.source === "extension");
}

function parseBooleanToggle(raw: string): boolean | undefined {
  const normalized = raw.trim().toLowerCase();
  if (normalized === "on" || normalized === "true" || normalized === "1" || normalized === "yes") {
    return true;
  }
  if (normalized === "off" || normalized === "false" || normalized === "0" || normalized === "no") {
    return false;
  }
  return undefined;
}

function formatSkillValidationMessage(
  displayPath: string,
  validation: ReturnType<typeof validateSkillFile>,
): string | undefined {
  const lines: string[] = [];
  for (const err of validation.errors) {
    lines.push(`- Error: ${err}`);
  }
  for (const warn of validation.warnings) {
    lines.push(`- Warning: ${warn}`);
  }
  if (validation.missingReferences.length > 0) {
    lines.push(
      `- Note: Referenced file(s) not yet on disk: ${validation.missingReferences.join(", ")}. Ensure these files are created before finishing.`,
    );
  }
  if (lines.length === 0) return undefined;
  return `[pi-learn validation for ${displayPath}]\n${lines.join("\n")}`;
}

export function createLearnExtension(options: CreateLearnExtensionOptions = {}) {
  return function learnExtension(pi: ExtensionAPI): void {
    let state: PersistedLearnState = createDefaultState();
    let approvalPromptOpen = false;
    let pendingReloadPaths: string[] = [];

    const getAgentDirArg = () => options.agentDir;
    const getHomeDirArg = () => options.homeDir ?? homedir();

    function persistState(): void {
      pi.appendEntry<PersistedLearnState>(STATE_ENTRY_TYPE, {
        ...state,
        modifiedPaths: [...state.modifiedPaths],
      });
    }

    function resetToIdle(persist = true): void {
      state = createDefaultState();
      if (persist) {
        persistState();
      }
    }

    function handleStatusCommand(ctx: ExtensionCommandContext): void {
      const config = loadLearnConfig(getAgentDirArg());
      const planAvailable = hasPlanExtensionCommand(pi.getCommands());
      const inventory = discoverCustomizationInventory({
        cwd: ctx.cwd,
        agentDir: getAgentDirArg(),
        homeDir: getHomeDirArg(),
        config,
      });

      const summaryLines = [
        `phase: ${state.phase}`,
        `pi-q3-plan: ${planAvailable ? "detected (auto Plan mode)" : "not detected (standalone fallback)"}`,
        `targets: global AGENTS.md | project AGENTS.md | project skill (${config.defaultWorkspaceSkillDir})`,
        `autoReload: ${config.autoReload ? "on" : "off"}`,
        `blockWritesWhileProposing: ${config.blockWritesWhileProposing ? "on" : "off"}`,
        `discovered: ${inventory.rules.length} rule(s), ${inventory.skills.length} skill(s)`,
      ];

      if (ctx.hasUI) {
        ctx.ui.notify(summaryLines.join(" | "), "info");
      }
    }

    function handleConfigCommand(match: RegExpExecArray, ctx: ExtensionCommandContext): void {
      const key = match[1]?.toLowerCase();
      const rawValue = match[2]?.trim();
      const current = loadLearnConfig(getAgentDirArg());

      if (!key) {
        if (ctx.hasUI) {
          ctx.ui.notify(
            `pi-learn config: autoReload=${current.autoReload}, blockWrites=${current.blockWritesWhileProposing}, workspaceSkillDir=${current.defaultWorkspaceSkillDir}, globalSkillDir=${current.defaultGlobalSkillDir}`,
            "info",
          );
        }
        return;
      }

      if (!rawValue) {
        if (ctx.hasUI) {
          ctx.ui.notify(`Missing value for "${match[1]}".`, "warning");
        }
        return;
      }

      if (key === "autoreload" || key === "auto-reload") {
        const parsed = parseBooleanToggle(rawValue);
        if (parsed === undefined) {
          if (ctx.hasUI) {
            ctx.ui.notify(`Invalid boolean "${rawValue}". Use on/off or true/false.`, "warning");
          }
          return;
        }
        const saved = saveLearnConfig({ autoReload: parsed }, getAgentDirArg());
        if (ctx.hasUI) {
          ctx.ui.notify(`pi-learn autoReload set to ${saved.autoReload ? "on" : "off"}`, "info");
        }
        return;
      }

      if (key === "blockwrites" || key === "block-writes") {
        const parsed = parseBooleanToggle(rawValue);
        if (parsed === undefined) {
          if (ctx.hasUI) {
            ctx.ui.notify(`Invalid boolean "${rawValue}". Use on/off or true/false.`, "warning");
          }
          return;
        }
        const saved = saveLearnConfig({ blockWritesWhileProposing: parsed }, getAgentDirArg());
        if (ctx.hasUI) {
          ctx.ui.notify(
            `pi-learn blockWritesWhileProposing set to ${saved.blockWritesWhileProposing ? "on" : "off"}`,
            "info",
          );
        }
        return;
      }

      if (key === "workspaceskilldir" || key === "workspace-skill-dir") {
        const saved = saveLearnConfig({ defaultWorkspaceSkillDir: rawValue }, getAgentDirArg());
        if (ctx.hasUI) {
          ctx.ui.notify(
            `pi-learn defaultWorkspaceSkillDir set to ${saved.defaultWorkspaceSkillDir}`,
            "info",
          );
        }
        return;
      }

      if (key === "globalskilldir" || key === "global-skill-dir") {
        const saved = saveLearnConfig({ defaultGlobalSkillDir: rawValue }, getAgentDirArg());
        if (ctx.hasUI) {
          ctx.ui.notify(
            `pi-learn defaultGlobalSkillDir set to ${saved.defaultGlobalSkillDir}`,
            "info",
          );
        }
      }
    }

    pi.registerMarkdownTransformer(
      (markdown, context) => {
        if (state.delegatedToPlan) return markdown;
        return transformLearningProposalMarkdown(markdown, context);
      },
      { messageTypes: ["assistant"] },
    );

    pi.registerCommand("learn", {
      description:
        "Reflect on session corrections and propose durable AGENTS.md rules or Agent Skills",
      getArgumentCompletions: (prefix: string): AutocompleteItem[] | null => {
        const trimmedStart = prefix.trimStart();
        const subcommands: AutocompleteItem[] = [
          {
            value: "--target global-agents",
            label: "--target global-agents",
            description: "Persist directly to global AGENTS.md (~/.pi/agent/AGENTS.md)",
          },
          {
            value: "--target project-agents",
            label: "--target project-agents",
            description: "Persist directly to project AGENTS.md",
          },
          {
            value: "--target project-skill",
            label: "--target project-skill",
            description: "Persist directly to a project Skill (.agents/skills/<name>/SKILL.md)",
          },
          {
            value: "--ask",
            label: "--ask",
            description: "Ask which destination to use before proposing changes",
          },
          {
            value: "status",
            label: "status",
            description: "Show pi-learn phase, pi-q3-plan status, and discovered customizations",
          },
          {
            value: "cancel",
            label: "cancel",
            description: "Cancel the active /learn workflow and return to idle",
          },
          {
            value: "config autoReload on",
            label: "config autoReload on",
            description: "Automatically reload Pi after applying learned rules/skills",
          },
          {
            value: "config autoReload off",
            label: "config autoReload off",
            description: "Disable automatic reload after applying learned rules/skills",
          },
        ];

        const lower = trimmedStart.toLowerCase();
        const matches = subcommands.filter((item) => item.value.toLowerCase().startsWith(lower));
        return matches.length > 0 ? matches : null;
      },
      handler: async (args, ctx) => {
        const trimmed = args.trim();

        if (trimmed === INTERNAL_RELOAD_ARG) {
          const paths = pendingReloadPaths;
          pendingReloadPaths = [];
          if (ctx.hasUI) {
            const label =
              paths.length > 0
                ? paths.map((p) => formatDisplayPath(p, ctx.cwd, getHomeDirArg())).join(", ")
                : "learned changes";
            ctx.ui.notify(`Reloading Pi to activate ${label}...`, "info");
          }
          await ctx.reload();
          return;
        }

        if (trimmed === "status") {
          handleStatusCommand(ctx);
          return;
        }

        if (trimmed === "cancel") {
          resetToIdle(true);
          if (ctx.hasUI) {
            ctx.ui.notify("Learn workflow cancelled.", "info");
          }
          return;
        }

        const configMatch = CONFIG_SUBCOMMAND_PATTERN.exec(trimmed);
        if (configMatch) {
          handleConfigCommand(configMatch, ctx);
          return;
        }

        if (!ctx.isIdle()) {
          if (ctx.hasUI) {
            ctx.ui.notify("Wait for the current turn to finish before running /learn.", "warning");
          }
          return;
        }

        const parsed = parseLearnCommandArgs(trimmed);
        if (parsed.error) {
          if (ctx.hasUI) {
            ctx.ui.notify(parsed.error, "warning");
          }
          return;
        }

        const delegatedToPlan = hasPlanExtensionCommand(pi.getCommands());

        state = {
          phase: "proposing",
          delegatedToPlan,
          ...(parsed.instruction ? { instruction: parsed.instruction } : {}),
          ...(parsed.targetHint ? { targetHint: parsed.targetHint } : {}),
          ...(parsed.forceAskTarget ? { forceAskTarget: true } : {}),
          modifiedPaths: [],
        };
        persistState();

        const triggerMessage = buildLearnTriggerMessage(parsed.instruction);
        if (delegatedToPlan) {
          pi.sendUserMessage(`/plan ${triggerMessage}`, {
            expandPromptTemplates: true,
          });
        } else {
          pi.sendUserMessage(triggerMessage);
        }
      },
    });

    pi.on("session_start", (_event, ctx) => {
      approvalPromptOpen = false;
      pendingReloadPaths = [];
      const reconstructed = reconstructLearnState(ctx.sessionManager.getBranch());
      state = reconstructed.state;
    });

    pi.on("session_tree", (_event, ctx) => {
      approvalPromptOpen = false;
      const reconstructed = reconstructLearnState(ctx.sessionManager.getBranch());
      state = reconstructed.state;
    });

    pi.on("session_shutdown", () => {
      approvalPromptOpen = false;
      pendingReloadPaths = [];
    });

    pi.on("before_agent_start", (event, ctx) => {
      const branch = ctx.sessionManager.getBranch();

      // 1. Detect phase transitions coordinated with pi-q3-plan
      if (state.phase === "proposing" && state.delegatedToPlan) {
        const planMode = findLatestPlanMode(branch);
        if (planMode === "default") {
          if (event.messageType === "user" && isImplementApprovalPrompt(event.prompt)) {
            state = {
              ...state,
              phase: "applying",
              modifiedPaths: [],
            };
            persistState();
          } else {
            resetToIdle(true);
          }
        }
      } else if (
        state.phase === "idle" &&
        event.messageType === "user" &&
        isFreshLearnHandoffPrompt(event.prompt)
      ) {
        // Handle pi-q3-plan Choice 2 ("Yes, clear context and implement") fresh-session handoff
        state = {
          phase: "applying",
          delegatedToPlan: true,
          modifiedPaths: [],
        };
        persistState();
      }

      const supportsSystemPatch = supportsMidConvoSystemMessages(ctx.model);
      const sections = event.systemPromptOptions?.sections;

      // 2. Deliver phase-appropriate instructions without busting prompt cache
      if (state.phase === "proposing") {
        const config = loadLearnConfig(getAgentDirArg());
        const inventory = discoverCustomizationInventory({
          cwd: ctx.cwd,
          agentDir: getAgentDirArg(),
          homeDir: getHomeDirArg(),
          config,
          loadedContextFiles: event.systemPromptOptions?.contextFiles,
          loadedSkills: event.systemPromptOptions?.skills,
        });
        const workflowPrompt = buildLearnWorkflowPrompt({
          instruction: state.instruction,
          targetHint: state.targetHint,
          forceAskTarget: state.forceAskTarget,
          inventory,
          config,
          delegatedToPlan: state.delegatedToPlan,
          agentDir: getAgentDirArg(),
          homeDir: getHomeDirArg(),
        });

        if (supportsSystemPatch && sections) {
          sections[LEARN_WORKFLOW_SECTION_KEY] = workflowPrompt;
          return;
        }

        const deliveredPhase = findLatestDeliveredLearnPhase(branch);
        if (deliveredPhase !== "proposing") {
          return {
            message: {
              customType: WORKFLOW_MESSAGE_TYPE,
              content: wrapLearnWorkflowMessage(workflowPrompt),
              display: false,
              details: { phase: "proposing" } satisfies WorkflowMessageDetails,
            },
          };
        }
        return;
      }

      if (state.phase === "applying") {
        const applyPrompt = loadLearnApplyPrompt(getAgentDirArg());
        if (supportsSystemPatch && sections) {
          sections[LEARN_WORKFLOW_SECTION_KEY] = applyPrompt;
          return;
        }

        const deliveredPhase = findLatestDeliveredLearnPhase(branch);
        if (deliveredPhase !== "applying") {
          return {
            message: {
              customType: WORKFLOW_MESSAGE_TYPE,
              content: wrapLearnWorkflowMessage(applyPrompt),
              display: false,
              details: { phase: "applying" } satisfies WorkflowMessageDetails,
            },
          };
        }
        return;
      }

      // state.phase === "idle"
      if (supportsSystemPatch && sections) {
        delete sections[LEARN_WORKFLOW_SECTION_KEY];
        return;
      }

      const deliveredPhase = findLatestDeliveredLearnPhase(branch);
      if (deliveredPhase === "proposing" || deliveredPhase === "applying") {
        return {
          message: {
            customType: WORKFLOW_MESSAGE_TYPE,
            content: wrapLearnWorkflowMessage(
              "The /learn workflow has ended. Resume normal operation.",
            ),
            display: false,
            details: { phase: "idle" } satisfies WorkflowMessageDetails,
          },
        };
      }
    });

    pi.on("tool_call", (event, ctx) => {
      if (state.phase !== "proposing") return;

      const config = loadLearnConfig(getAgentDirArg());
      if (!config.blockWritesWhileProposing) return;

      if (
        state.delegatedToPlan &&
        findLatestPlanMode(ctx.sessionManager.getBranch()) === "default"
      ) {
        return;
      }

      if (isToolCallEventType("write", event) || isToolCallEventType("edit", event)) {
        return {
          block: true,
          reason:
            "Cannot modify files while /learn is proposing changes. Output your proposal in a <proposed_plan> block and wait for user approval before editing files.",
        };
      }
    });

    pi.on("tool_result", (event, ctx) => {
      if (state.phase !== "applying") return;
      if (event.isError) return;
      if (event.toolName !== "write" && event.toolName !== "edit") return;

      const rawPath = typeof event.input?.path === "string" ? event.input.path.trim() : "";
      if (!rawPath) return;

      const absPath = resolveConfiguredPath(rawPath, ctx.cwd, getHomeDirArg());
      if (!state.modifiedPaths.includes(absPath)) {
        state = {
          ...state,
          modifiedPaths: [...state.modifiedPaths, absPath],
        };
        persistState();
      }

      if (isSkillFilePath(absPath)) {
        const validation = validateSkillFile(absPath);
        const displayPath = formatDisplayPath(absPath, ctx.cwd, getHomeDirArg());
        const feedback = formatSkillValidationMessage(displayPath, validation);
        if (feedback) {
          return {
            content: [...event.content, { type: "text", text: `\n\n${feedback}` }],
          };
        }
      }
    });

    pi.on("agent_settled", async (event, ctx) => {
      if (state.phase === "applying") {
        const appliedPaths = [...state.modifiedPaths];
        resetToIdle(true);

        if (event.aborted) {
          return;
        }

        // Check for any dangling references in modified SKILL.md files after all edits settled
        if (ctx.hasUI) {
          const danglingWarnings: string[] = [];
          for (const absPath of appliedPaths) {
            if (!isSkillFilePath(absPath)) continue;
            const validation = validateSkillFile(absPath);
            if (validation.missingReferences.length > 0) {
              const display = formatDisplayPath(absPath, ctx.cwd, getHomeDirArg());
              danglingWarnings.push(
                `${display} references missing file(s): ${validation.missingReferences.join(", ")}`,
              );
            }
          }
          if (danglingWarnings.length > 0) {
            ctx.ui.notify(`pi-learn warning: ${danglingWarnings.join("; ")}`, "warning");
          }
        }

        if (appliedPaths.length === 0) {
          return;
        }

        const config = loadLearnConfig(getAgentDirArg());
        if (config.autoReload) {
          pendingReloadPaths = appliedPaths;
          pi.sendUserMessage(`/learn ${INTERNAL_RELOAD_ARG}`, {
            expandPromptTemplates: true,
          });
        } else if (ctx.hasUI) {
          const displayList = appliedPaths
            .map((p) => formatDisplayPath(p, ctx.cwd, getHomeDirArg()))
            .join(", ");
          ctx.ui.notify(
            `Applied learning changes (${displayList}). Run /reload to activate them.`,
            "info",
          );
        }
        return;
      }

      // Standalone fallback approval flow when pi-q3-plan is not installed
      if (state.phase !== "proposing" || state.delegatedToPlan || event.aborted) {
        return;
      }
      if (approvalPromptOpen) {
        return;
      }

      const latest = findLatestAssistantEntry(ctx.sessionManager.getBranch());
      if (!latest || latest.stopReason !== "stop") return;
      if (latest.entryId === state.lastPromptedAssistantEntryId) return;

      const extracted = extractProposal(latest.text);
      if (!extracted) return;

      state = {
        ...state,
        lastPromptedAssistantEntryId: latest.entryId,
      };
      persistState();

      if (!ctx.hasUI) return;

      approvalPromptOpen = true;
      let choice;
      try {
        choice = await promptStandaloneLearnApproval(ctx);
      } finally {
        approvalPromptOpen = false;
      }

      if (choice === "apply") {
        state = {
          ...state,
          phase: "applying",
          modifiedPaths: [],
        };
        persistState();
        pi.sendUserMessage(PLAN_IMPLEMENT_MESSAGE);
        return;
      }

      if (choice === "cancel") {
        resetToIdle(true);
        ctx.ui.notify("Learning proposal discarded.", "info");
      }
    });
  };
}

export default createLearnExtension();
