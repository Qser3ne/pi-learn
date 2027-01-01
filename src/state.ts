import type { SessionEntry } from "@earendil-works/pi-coding-agent";
import {
  LEARN_TARGETS,
  PLAN_IMPLEMENT_MESSAGE,
  PLAN_STATE_ENTRY_TYPE,
  PROPOSAL_HEADING_PREFIX,
  STATE_ENTRY_TYPE,
  WORKFLOW_MESSAGE_TYPE,
  type LearnPhase,
  type LearnTarget,
  type PersistedLearnState,
  type PlanModeValue,
  type WorkflowMessageDetails,
} from "./types.ts";

export function createDefaultState(): PersistedLearnState {
  return {
    phase: "idle",
    delegatedToPlan: false,
    modifiedPaths: [],
  };
}

function isLearnPhase(value: unknown): value is LearnPhase {
  return value === "idle" || value === "proposing" || value === "applying";
}

export function isLearnTarget(value: unknown): value is LearnTarget {
  return typeof value === "string" && (LEARN_TARGETS as readonly string[]).includes(value);
}

export function normalizePersistedState(data: unknown): PersistedLearnState | null {
  if (typeof data !== "object" || data === null || Array.isArray(data)) {
    return null;
  }
  const raw = data as Record<string, unknown>;
  if (!isLearnPhase(raw.phase)) {
    return null;
  }

  const modifiedPaths: string[] = Array.isArray(raw.modifiedPaths)
    ? raw.modifiedPaths.filter((p): p is string => typeof p === "string" && p.trim().length > 0)
    : [];

  const state: PersistedLearnState = {
    phase: raw.phase,
    delegatedToPlan: raw.delegatedToPlan === true,
    modifiedPaths: [...new Set(modifiedPaths)],
  };

  if (typeof raw.instruction === "string" && raw.instruction.trim().length > 0) {
    state.instruction = raw.instruction.trim();
  }
  if (isLearnTarget(raw.targetHint)) {
    state.targetHint = raw.targetHint;
  }
  if (raw.forceAskTarget === true) {
    state.forceAskTarget = true;
  }
  if (
    typeof raw.lastPromptedAssistantEntryId === "string" &&
    raw.lastPromptedAssistantEntryId.length > 0
  ) {
    state.lastPromptedAssistantEntryId = raw.lastPromptedAssistantEntryId;
  }

  return state;
}

export interface ReconstructedLearnState {
  state: PersistedLearnState;
  hasPersistedEntry: boolean;
}

export function reconstructLearnState(
  entries: readonly SessionEntry[],
): ReconstructedLearnState {
  let latest: PersistedLearnState | null = null;
  for (const entry of entries) {
    if (entry.type === "custom" && entry.customType === STATE_ENTRY_TYPE) {
      const normalized = normalizePersistedState(entry.data);
      if (normalized) {
        latest = normalized;
      }
    }
  }
  if (latest) {
    return { state: latest, hasPersistedEntry: true };
  }
  return { state: createDefaultState(), hasPersistedEntry: false };
}

/**
 * Inspect the latest `pi-q3-plan:state` entry on the active branch, if present.
 */
export function findLatestPlanMode(
  entries: readonly SessionEntry[],
): PlanModeValue | undefined {
  for (let i = entries.length - 1; i >= 0; i--) {
    const entry = entries[i];
    if (!entry || entry.type !== "custom" || entry.customType !== PLAN_STATE_ENTRY_TYPE) {
      continue;
    }
    const data = entry.data as Record<string, unknown> | undefined;
    if (data?.mode === "plan" || data?.mode === "default") {
      return data.mode;
    }
  }
  return undefined;
}

/**
 * Determine the latest `pi-learn:workflow` phase already delivered into verbatim model
 * context since the most recent compaction boundary (used for models without mid-convo
 * system message support).
 */
export function findLatestDeliveredLearnPhase(
  entries: readonly SessionEntry[],
): LearnPhase | undefined {
  for (let i = entries.length - 1; i >= 0; i--) {
    const entry = entries[i];
    if (!entry) continue;
    if (entry.type === "compaction") {
      return undefined;
    }
    if (entry.type === "custom_message" && entry.customType === WORKFLOW_MESSAGE_TYPE) {
      const details = entry.details as Partial<WorkflowMessageDetails> | undefined;
      if (details?.phase && isLearnPhase(details.phase)) {
        return details.phase;
      }
    }
  }
  return undefined;
}

/**
 * Whether the active model natively preserves mid-conversation `role: "system"` messages
 * in place instead of collapsing them back into Turn 0's system instruction.
 */
export function supportsMidConvoSystemMessages(model: unknown): boolean {
  if (!model || typeof model !== "object") return false;
  const compat = (model as { compat?: { supportsMidConvoSystemMessages?: unknown } }).compat;
  return compat?.supportsMidConvoSystemMessages === true;
}

export function isImplementApprovalPrompt(prompt: string): boolean {
  const trimmed = prompt.trim();
  return (
    trimmed === PLAN_IMPLEMENT_MESSAGE ||
    trimmed.startsWith("Implement the approved plan") ||
    trimmed.startsWith("Implement the following approved plan")
  );
}

/**
 * Detect when `pi-q3-plan` Choice 2 ("Yes, clear context and implement") opens a fresh
 * session carrying a `# Learning Proposal` document.
 */
export function isFreshLearnHandoffPrompt(prompt: string): boolean {
  const trimmed = prompt.trim();
  if (
    !trimmed.startsWith("Implement the approved plan") &&
    !trimmed.startsWith("Implement the following approved plan")
  ) {
    return false;
  }
  return trimmed.includes(PROPOSAL_HEADING_PREFIX);
}

export interface LatestAssistantSnapshot {
  entryId: string;
  text: string;
  stopReason?: string;
}

export function findLatestAssistantEntry(
  entries: readonly SessionEntry[],
): LatestAssistantSnapshot | null {
  for (let i = entries.length - 1; i >= 0; i--) {
    const entry = entries[i];
    if (!entry || entry.type !== "message") continue;
    const msg = entry.message;
    if (msg.role !== "assistant") continue;

    let text = "";
    if (typeof msg.content === "string") {
      text = msg.content;
    } else if (Array.isArray(msg.content)) {
      for (const part of msg.content) {
        if (
          part &&
          typeof part === "object" &&
          "type" in part &&
          part.type === "text" &&
          "text" in part
        ) {
          text += String(part.text);
        }
      }
    }

    return {
      entryId: entry.id,
      text,
      stopReason:
        "stopReason" in msg && typeof msg.stopReason === "string" ? msg.stopReason : undefined,
    };
  }
  return null;
}
