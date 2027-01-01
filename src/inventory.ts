import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, join, relative, resolve } from "node:path";
import { getAgentDir } from "@earendil-works/pi-coding-agent";
import {
  DEFAULT_LEARN_CONFIG,
  formatDisplayPath,
  resolveConfiguredPath,
} from "./config.ts";
import { parseFrontmatter } from "./skill-validator.ts";
import type {
  CustomizationInventory,
  DiscoveredRule,
  DiscoveredSkill,
  LearnConfig,
} from "./types.ts";

const RULE_FILENAMES = [
  "AGENTS.override.md",
  "AGENTS.md",
  "AGENTS.MD",
  "CLAUDE.md",
  "CLAUDE.MD",
] as const;

const SKIP_DIRS = new Set(["node_modules", ".git", "dist", "build", ".next", "target"]);
const MAX_SKILL_SCAN_DEPTH = 4;
const MAX_REFERENCE_SCAN_DEPTH = 3;

export interface LoadedContextFileHint {
  path?: string;
}

export interface LoadedSkillHint {
  name?: string;
  description?: string;
  filePath?: string;
  path?: string;
}

export interface DiscoverInventoryOptions {
  cwd: string;
  agentDir?: string;
  homeDir?: string;
  config?: LearnConfig;
  loadedContextFiles?: readonly LoadedContextFileHint[];
  loadedSkills?: readonly LoadedSkillHint[];
}

export function findGitRoot(startDir: string): string | undefined {
  let current = resolve(startDir);
  while (true) {
    if (existsSync(join(current, ".git"))) {
      return current;
    }
    const parent = dirname(current);
    if (parent === current) {
      return undefined;
    }
    current = parent;
  }
}

function collectAncestorDirs(cwd: string, root: string): string[] {
  const dirs: string[] = [];
  const resolvedRoot = resolve(root);
  let current = resolve(cwd);
  while (true) {
    dirs.push(current);
    if (current === resolvedRoot) break;
    const parent = dirname(current);
    if (parent === current) break;
    current = parent;
  }
  return dirs.reverse();
}

function safeIsFile(filePath: string): boolean {
  try {
    return statSync(filePath).isFile();
  } catch {
    return false;
  }
}

function safeIsDirectory(dirPath: string): boolean {
  try {
    return statSync(dirPath).isDirectory();
  } catch {
    return false;
  }
}

function scanReferenceFiles(skillDir: string): string[] {
  const refsRoot = join(skillDir, "references");
  if (!safeIsDirectory(refsRoot)) return [];

  const found: string[] = [];
  function walk(dir: string, depth: number): void {
    if (depth > MAX_REFERENCE_SCAN_DEPTH) return;
    let entries;
    try {
      entries = readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (entry.name.startsWith(".")) continue;
      const fullPath = join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(fullPath, depth + 1);
      } else if (entry.isFile()) {
        const rel = relative(skillDir, fullPath).split("\\").join("/");
        found.push(rel);
      }
    }
  }

  walk(refsRoot, 0);
  found.sort();
  return found;
}

function scanSkillFilesInRoot(skillsRoot: string): string[] {
  if (!safeIsDirectory(skillsRoot)) return [];

  const results: string[] = [];
  function walk(dir: string, depth: number): void {
    if (depth > MAX_SKILL_SCAN_DEPTH) return;
    let entries;
    try {
      entries = readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      const fullPath = join(dir, entry.name);
      if (entry.isFile() && entry.name === "SKILL.md") {
        results.push(fullPath);
        continue;
      }
      if (entry.isDirectory()) {
        if (entry.name.startsWith(".") || SKIP_DIRS.has(entry.name)) continue;
        walk(fullPath, depth + 1);
      }
    }
  }

  walk(skillsRoot, 0);
  results.sort();
  return results;
}

function readSkillRecord(
  filePath: string,
  scope: "workspace" | "global",
  cwd: string,
  homeDir: string,
  loadedSkillPaths: Set<string>,
  hint?: LoadedSkillHint,
): DiscoveredSkill | null {
  const resolved = resolve(filePath);
  let content = "";
  let lineCount = 0;
  try {
    content = readFileSync(resolved, "utf8");
    lineCount = content.length === 0 ? 0 : content.split(/\r?\n/).length;
  } catch {
    return null;
  }

  const parsed = parseFrontmatter(content);
  const dirPath = dirname(resolved);
  const name = parsed.fields.name || hint?.name || basename(dirPath);
  const description = parsed.fields.description || hint?.description || "";
  const references = scanReferenceFiles(dirPath);

  return {
    scope,
    name,
    description,
    filePath: resolved,
    displayPath: formatDisplayPath(resolved, cwd, homeDir),
    dirPath,
    lineCount,
    references,
    loadedByPi: loadedSkillPaths.has(resolved),
  };
}

function isPathInside(targetPath: string, rootDir: string): boolean {
  const rel = relative(resolve(rootDir), resolve(targetPath));
  return rel === "" || (!rel.startsWith("..") && !rel.startsWith("/") && !rel.includes(":"));
}

export function discoverCustomizationInventory(
  options: DiscoverInventoryOptions,
): CustomizationInventory {
  const cwd = resolve(options.cwd);
  const agentDir = resolve(options.agentDir ?? getAgentDir());
  const homeDir = resolve(options.homeDir ?? homedir());
  const config = options.config ?? DEFAULT_LEARN_CONFIG;
  const gitRoot = findGitRoot(cwd);
  const workspaceRoot = gitRoot ?? cwd;
  const ancestorDirs = collectAncestorDirs(cwd, workspaceRoot);

  const loadedContextPaths = new Set<string>();
  for (const item of options.loadedContextFiles ?? []) {
    if (typeof item?.path === "string" && item.path.trim().length > 0) {
      loadedContextPaths.add(resolve(item.path));
    }
  }

  const loadedSkillPaths = new Set<string>();
  const loadedSkillHintByPath = new Map<string, LoadedSkillHint>();
  for (const item of options.loadedSkills ?? []) {
    const rawPath = item?.filePath ?? item?.path;
    if (typeof rawPath === "string" && rawPath.trim().length > 0) {
      const resolved = resolve(rawPath);
      loadedSkillPaths.add(resolved);
      loadedSkillHintByPath.set(resolved, item);
    }
  }

  // 1. Discover rules (AGENTS.md / CLAUDE.md)
  const rules: DiscoveredRule[] = [];
  const seenRulePaths = new Set<string>();

  const addRule = (filePath: string, scope: "workspace" | "global") => {
    const resolved = resolve(filePath);
    if (seenRulePaths.has(resolved)) return;
    if (!safeIsFile(resolved)) return;
    seenRulePaths.add(resolved);
    rules.push({
      scope,
      path: resolved,
      displayPath: formatDisplayPath(resolved, cwd, homeDir),
      filename: basename(resolved),
      loadedByPi: loadedContextPaths.has(resolved),
    });
  };

  for (const dir of ancestorDirs) {
    for (const filename of RULE_FILENAMES) {
      addRule(join(dir, filename), "workspace");
    }
  }
  for (const filename of RULE_FILENAMES) {
    addRule(join(agentDir, filename), "global");
  }
  for (const loadedPath of loadedContextPaths) {
    const scope = isPathInside(loadedPath, workspaceRoot) ? "workspace" : "global";
    addRule(loadedPath, scope);
  }

  // 2. Discover skills (.agents/skills, .pi/skills, ~/.agents/skills, <agentDir>/skills, configured dirs)
  const skills: DiscoveredSkill[] = [];
  const seenSkillPaths = new Set<string>();

  const addSkill = (filePath: string, scope: "workspace" | "global") => {
    const resolved = resolve(filePath);
    if (seenSkillPaths.has(resolved)) return;
    const record = readSkillRecord(
      resolved,
      scope,
      cwd,
      homeDir,
      loadedSkillPaths,
      loadedSkillHintByPath.get(resolved),
    );
    if (!record) return;
    seenSkillPaths.add(resolved);
    skills.push(record);
  };

  const workspaceSkillRoots = new Set<string>();
  for (const dir of ancestorDirs) {
    workspaceSkillRoots.add(join(dir, ".agents", "skills"));
    workspaceSkillRoots.add(join(dir, ".pi", "skills"));
  }
  workspaceSkillRoots.add(
    resolveConfiguredPath(config.defaultWorkspaceSkillDir, workspaceRoot, homeDir),
  );

  for (const root of workspaceSkillRoots) {
    for (const skillFile of scanSkillFilesInRoot(root)) {
      addSkill(skillFile, "workspace");
    }
  }

  const globalSkillRoots = new Set<string>([
    join(homeDir, ".agents", "skills"),
    join(agentDir, "skills"),
    resolveConfiguredPath(config.defaultGlobalSkillDir, agentDir, homeDir),
  ]);

  for (const root of globalSkillRoots) {
    for (const skillFile of scanSkillFilesInRoot(root)) {
      addSkill(skillFile, "global");
    }
  }

  for (const loadedPath of loadedSkillPaths) {
    const scope = isPathInside(loadedPath, workspaceRoot) ? "workspace" : "global";
    addSkill(loadedPath, scope);
  }

  return {
    cwd,
    workspaceRoot,
    gitRoot,
    agentDir,
    rules,
    skills,
  };
}

function truncateDescription(text: string, maxLen = 140): string {
  const singleLine = text.replace(/\s+/g, " ").trim();
  if (singleLine.length <= maxLen) return singleLine;
  return `${singleLine.slice(0, maxLen - 1)}…`;
}

export function formatInventoryMarkdown(
  inventory: CustomizationInventory,
  config: LearnConfig = DEFAULT_LEARN_CONFIG,
  homeDir: string = homedir(),
): string {
  const lines: string[] = [];
  const globalRuleDefault = formatDisplayPath(
    join(inventory.agentDir, "AGENTS.md"),
    inventory.cwd,
    homeDir,
  );
  const workspaceRuleDefault = formatDisplayPath(
    join(inventory.workspaceRoot, "AGENTS.md"),
    inventory.cwd,
    homeDir,
  );
  const workspaceSkillDefault = formatDisplayPath(
    resolveConfiguredPath(config.defaultWorkspaceSkillDir, inventory.workspaceRoot, homeDir),
    inventory.cwd,
    homeDir,
  );

  lines.push("## Discovered Customizations Inventory");
  lines.push("");
  lines.push(`- Workspace root: \`${formatDisplayPath(inventory.workspaceRoot, inventory.cwd, homeDir)}\` (${inventory.workspaceRoot})`);
  lines.push("- Standard persistence destinations (choose among these 3):");
  lines.push(`  1. **Global AGENTS.md**: \`${globalRuleDefault}\``);
  lines.push(`  2. **Project AGENTS.md**: \`${workspaceRuleDefault}\``);
  lines.push(`  3. **Project Skill**: \`${workspaceSkillDefault}/<name>/SKILL.md\` (plus \`references/<topic>.md\` when sizable)`);
  lines.push("");

  lines.push("### Existing Rules (Context Files)");
  if (inventory.rules.length === 0) {
    lines.push("- (none found)");
  } else {
    for (const rule of inventory.rules) {
      const loadedTag = rule.loadedByPi ? " [loaded]" : "";
      lines.push(`- [${rule.scope}] \`${rule.displayPath}\`${loadedTag}`);
    }
  }
  lines.push("");

  const workspaceSkills = inventory.skills.filter((s) => s.scope === "workspace");
  const globalSkills = inventory.skills.filter((s) => s.scope === "global");

  lines.push("### Existing Project Skills (Prefer updating in place)");
  if (workspaceSkills.length === 0) {
    lines.push("- (none found)");
  } else {
    for (const skill of workspaceSkills) {
      const loadedTag = skill.loadedByPi ? " [loaded]" : "";
      const desc = skill.description ? ` — ${truncateDescription(skill.description)}` : "";
      const refs =
        skill.references.length > 0
          ? ` | references: ${skill.references.map((r) => `\`${r}\``).join(", ")}`
          : "";
      lines.push(
        `- [workspace] \`${skill.name}\` (\`${skill.displayPath}\`, ${skill.lineCount} lines${loadedTag})${desc}${refs}`,
      );
    }
  }

  if (globalSkills.length > 0) {
    lines.push("");
    lines.push("### Existing Global Skills (Read-only reference — do not target unless user explicitly requests)");
    for (const skill of globalSkills) {
      const loadedTag = skill.loadedByPi ? " [loaded]" : "";
      const desc = skill.description ? ` — ${truncateDescription(skill.description)}` : "";
      const refs =
        skill.references.length > 0
          ? ` | references: ${skill.references.map((r) => `\`${r}\``).join(", ")}`
          : "";
      lines.push(
        `- [global] \`${skill.name}\` (\`${skill.displayPath}\`, ${skill.lineCount} lines${loadedTag})${desc}${refs}`,
      );
    }
  }

  return lines.join("\n");
}
