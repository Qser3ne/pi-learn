export type LearnPhase = "idle" | "proposing" | "applying";

export type LearnTarget = "global-agents" | "project-agents" | "project-skill";

export const LEARN_TARGETS: readonly LearnTarget[] = [
  "global-agents",
  "project-agents",
  "project-skill",
] as const;

export type StandaloneApprovalChoice = "apply" | "refine" | "cancel";

export type PlanModeValue = "default" | "plan";

export interface LearnConfig {
  /** Automatically run ctx.reload() after applying learned changes so new rules/skills take effect immediately. */
  autoReload: boolean;
  /** Default workspace directory for newly created skills (relative to workspace root or absolute). */
  defaultWorkspaceSkillDir: string;
  /** Default global directory for newly created skills (supports ~/ prefix). */
  defaultGlobalSkillDir: string;
  /** Block write/edit tool calls while /learn is in the proposing phase before approval. */
  blockWritesWhileProposing: boolean;
}

export interface PersistedLearnState {
  phase: LearnPhase;
  delegatedToPlan: boolean;
  instruction?: string;
  targetHint?: LearnTarget;
  forceAskTarget?: boolean;
  modifiedPaths: string[];
  lastPromptedAssistantEntryId?: string;
}

export interface WorkflowMessageDetails {
  phase: LearnPhase;
}

export interface DiscoveredRule {
  scope: "workspace" | "global";
  path: string;
  displayPath: string;
  filename: string;
  loadedByPi: boolean;
}

export interface DiscoveredSkill {
  scope: "workspace" | "global";
  name: string;
  description: string;
  filePath: string;
  displayPath: string;
  dirPath: string;
  lineCount: number;
  references: string[];
  loadedByPi: boolean;
}

export interface CustomizationInventory {
  cwd: string;
  workspaceRoot: string;
  gitRoot?: string;
  agentDir: string;
  rules: DiscoveredRule[];
  skills: DiscoveredSkill[];
}

export const STATE_ENTRY_TYPE = "pi-learn:state";
export const WORKFLOW_MESSAGE_TYPE = "pi-learn:workflow";
export const CONFIG_FILENAME = "pi-learn.json";
export const USER_PROMPTS_SUBDIR = "pi-learn";
export const INTERNAL_RELOAD_ARG = "__reload";

export const PLAN_STATE_ENTRY_TYPE = "pi-q3-plan:state";
export const PLAN_IMPLEMENT_MESSAGE = "Implement the plan.";
export const PROPOSAL_HEADING_PREFIX = "# Learning Proposal";
