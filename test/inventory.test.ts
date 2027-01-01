import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import {
  discoverCustomizationInventory,
  formatInventoryMarkdown,
} from "../src/inventory.ts";

test("discoverCustomizationInventory scans workspace ancestors to git root, global dirs, line counts, and references", () => {
  const root = mkdtempSync(join(tmpdir(), "pi-learn-inv-"));
  const homeDir = join(root, "home");
  const agentDir = join(homeDir, ".pi", "agent");
  const repoRoot = join(root, "repo");
  const subPkg = join(repoRoot, "packages", "api");

  try {
    mkdirSync(join(repoRoot, ".git"), { recursive: true });
    mkdirSync(subPkg, { recursive: true });
    mkdirSync(agentDir, { recursive: true });

    // Rules: root AGENTS.md, subpkg CLAUDE.md, global AGENTS.md
    const rootAgents = join(repoRoot, "AGENTS.md");
    const subClaude = join(subPkg, "CLAUDE.md");
    const globalAgents = join(agentDir, "AGENTS.md");
    writeFileSync(rootAgents, "# Repo rules\n", "utf8");
    writeFileSync(subClaude, "# Subpackage notes\n", "utf8");
    writeFileSync(globalAgents, "# Global rules\n", "utf8");

    // Workspace skill in .agents/skills with references/
    const dbSkillDir = join(repoRoot, ".agents", "skills", "db-migrations");
    mkdirSync(join(dbSkillDir, "references"), { recursive: true });
    const dbSkillPath = join(dbSkillDir, "SKILL.md");
    writeFileSync(
      dbSkillPath,
      [
        "---",
        "name: db-migrations",
        "description: >-",
        "  Run and troubleshoot database migrations safely.",
        "  Use when creating or debugging schema changes.",
        "---",
        "",
        "# DB Migrations",
        "Read `references/rollback.md` when rolling back failed migrations.",
      ].join("\n"),
      "utf8",
    );
    writeFileSync(join(dbSkillDir, "references", "rollback.md"), "# Rollback\n", "utf8");
    writeFileSync(join(dbSkillDir, "references", "locks.md"), "# Locks\n", "utf8");

    // Workspace skill in .pi/skills
    const piSkillDir = join(repoRoot, ".pi", "skills", "legacy-tool");
    mkdirSync(piSkillDir, { recursive: true });
    const piSkillPath = join(piSkillDir, "SKILL.md");
    writeFileSync(
      piSkillPath,
      "---\nname: legacy-tool\ndescription: Legacy project helper.\n---\n# Legacy\n",
      "utf8",
    );

    // Global skill in ~/.agents/skills
    const globalSkillDir = join(homeDir, ".agents", "skills", "git-bisect");
    mkdirSync(globalSkillDir, { recursive: true });
    const globalSkillPath = join(globalSkillDir, "SKILL.md");
    writeFileSync(
      globalSkillPath,
      "---\nname: git-bisect\ndescription: Automate git bisect runs.\n---\n# Bisect\n",
      "utf8",
    );

    const inventory = discoverCustomizationInventory({
      cwd: subPkg,
      agentDir,
      homeDir,
      loadedContextFiles: [{ path: rootAgents }, { path: globalAgents }],
      loadedSkills: [{ filePath: dbSkillPath }],
    });

    assert.equal(inventory.gitRoot, repoRoot);
    assert.equal(inventory.workspaceRoot, repoRoot);

    const rulePaths = inventory.rules.map((r) => r.path);
    assert.ok(rulePaths.includes(rootAgents));
    assert.ok(rulePaths.includes(subClaude));
    assert.ok(rulePaths.includes(globalAgents));
    assert.equal(inventory.rules.find((r) => r.path === rootAgents)?.loadedByPi, true);
    assert.equal(inventory.rules.find((r) => r.path === subClaude)?.loadedByPi, false);

    assert.equal(inventory.skills.length, 3);
    const dbSkill = inventory.skills.find((s) => s.name === "db-migrations");
    assert.ok(dbSkill);
    assert.equal(dbSkill.scope, "workspace");
    assert.equal(dbSkill.loadedByPi, true);
    assert.equal(dbSkill.lineCount, 9);
    assert.deepEqual(dbSkill.references, ["references/locks.md", "references/rollback.md"]);
    assert.match(dbSkill.description, /Run and troubleshoot database migrations/);

    const piSkill = inventory.skills.find((s) => s.name === "legacy-tool");
    assert.ok(piSkill);
    assert.equal(piSkill.scope, "workspace");

    const globalSkill = inventory.skills.find((s) => s.name === "git-bisect");
    assert.ok(globalSkill);
    assert.equal(globalSkill.scope, "global");

    const markdown = formatInventoryMarkdown(inventory, undefined, homeDir);
    assert.match(markdown, /1\. \*\*Global AGENTS\.md\*\*:/);
    assert.match(markdown, /2\. \*\*Project AGENTS\.md\*\*:/);
    assert.match(markdown, /3\. \*\*Project Skill\*\*: `.*\/\.agents\/skills\/<name>\/SKILL\.md`/);
    assert.match(markdown, /Existing Project Skills/);
    assert.match(markdown, /Existing Global Skills \(Read-only reference/);
    assert.match(markdown, /db-migrations/);
    assert.match(markdown, /9 lines \[loaded\]/);
    assert.match(markdown, /references: `references\/locks\.md`, `references\/rollback\.md`/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
