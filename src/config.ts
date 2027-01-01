import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, isAbsolute, join, relative, resolve } from "node:path";
import { getAgentDir } from "@earendil-works/pi-coding-agent";
import { CONFIG_FILENAME, type LearnConfig } from "./types.ts";

export const DEFAULT_LEARN_CONFIG: LearnConfig = {
  autoReload: true,
  defaultWorkspaceSkillDir: ".agents/skills",
  defaultGlobalSkillDir: "~/.agents/skills",
  blockWritesWhileProposing: true,
};

function normalizeNonEmptyString(value: unknown, fallback: string): string {
  if (typeof value !== "string") return fallback;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : fallback;
}

function normalizeBoolean(value: unknown, fallback: boolean): boolean {
  return typeof value === "boolean" ? value : fallback;
}

export function resolveConfigPath(agentDir: string = getAgentDir()): string {
  return join(agentDir, CONFIG_FILENAME);
}

export function loadLearnConfig(agentDir: string = getAgentDir()): LearnConfig {
  const filePath = resolveConfigPath(agentDir);
  try {
    const raw = readFileSync(filePath, "utf8");
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
      return { ...DEFAULT_LEARN_CONFIG };
    }
    const record = parsed as Record<string, unknown>;
    return {
      autoReload: normalizeBoolean(record.autoReload, DEFAULT_LEARN_CONFIG.autoReload),
      defaultWorkspaceSkillDir: normalizeNonEmptyString(
        record.defaultWorkspaceSkillDir,
        DEFAULT_LEARN_CONFIG.defaultWorkspaceSkillDir,
      ),
      defaultGlobalSkillDir: normalizeNonEmptyString(
        record.defaultGlobalSkillDir,
        DEFAULT_LEARN_CONFIG.defaultGlobalSkillDir,
      ),
      blockWritesWhileProposing: normalizeBoolean(
        record.blockWritesWhileProposing,
        DEFAULT_LEARN_CONFIG.blockWritesWhileProposing,
      ),
    };
  } catch {
    return { ...DEFAULT_LEARN_CONFIG };
  }
}

export function saveLearnConfig(
  patch: Partial<LearnConfig>,
  agentDir: string = getAgentDir(),
): LearnConfig {
  const existing = loadLearnConfig(agentDir);
  const normalized: LearnConfig = {
    autoReload:
      patch.autoReload !== undefined
        ? normalizeBoolean(patch.autoReload, existing.autoReload)
        : existing.autoReload,
    defaultWorkspaceSkillDir:
      patch.defaultWorkspaceSkillDir !== undefined
        ? normalizeNonEmptyString(patch.defaultWorkspaceSkillDir, existing.defaultWorkspaceSkillDir)
        : existing.defaultWorkspaceSkillDir,
    defaultGlobalSkillDir:
      patch.defaultGlobalSkillDir !== undefined
        ? normalizeNonEmptyString(patch.defaultGlobalSkillDir, existing.defaultGlobalSkillDir)
        : existing.defaultGlobalSkillDir,
    blockWritesWhileProposing:
      patch.blockWritesWhileProposing !== undefined
        ? normalizeBoolean(patch.blockWritesWhileProposing, existing.blockWritesWhileProposing)
        : existing.blockWritesWhileProposing,
  };

  const filePath = resolveConfigPath(agentDir);
  mkdirSync(dirname(filePath), { recursive: true });
  writeFileSync(filePath, `${JSON.stringify(normalized, null, 2)}\n`, "utf8");
  return normalized;
}

export function expandHomePath(inputPath: string, homeDir: string = homedir()): string {
  if (inputPath === "~") return homeDir;
  if (inputPath.startsWith("~/") || inputPath.startsWith("~\\")) {
    return join(homeDir, inputPath.slice(2));
  }
  return inputPath;
}

export function resolveConfiguredPath(
  inputPath: string,
  baseDir: string,
  homeDir: string = homedir(),
): string {
  const expanded = expandHomePath(inputPath, homeDir);
  return isAbsolute(expanded) ? resolve(expanded) : resolve(baseDir, expanded);
}

export function formatDisplayPath(
  absPath: string,
  cwd: string,
  homeDir: string = homedir(),
): string {
  const resolved = resolve(absPath);
  const resolvedCwd = resolve(cwd);
  const rel = relative(resolvedCwd, resolved);
  if (rel === "") return ".";
  if (!rel.startsWith("..") && !isAbsolute(rel)) {
    return rel.split("\\").join("/");
  }
  const resolvedHome = resolve(homeDir);
  if (resolved === resolvedHome) return "~";
  if (resolved.startsWith(`${resolvedHome}/`) || resolved.startsWith(`${resolvedHome}\\`)) {
    return `~/${resolved.slice(resolvedHome.length + 1).split("\\").join("/")}`;
  }
  return resolved.split("\\").join("/");
}
