import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import {
  DEFAULT_LEARN_CONFIG,
  expandHomePath,
  formatDisplayPath,
  loadLearnConfig,
  resolveConfigPath,
  saveLearnConfig,
} from "../src/config.ts";

test("loadLearnConfig returns defaults when file is missing or malformed", () => {
  const dir = mkdtempSync(join(tmpdir(), "pi-learn-config-"));
  try {
    assert.deepEqual(loadLearnConfig(dir), DEFAULT_LEARN_CONFIG);

    writeFileSync(resolveConfigPath(dir), "{not valid json", "utf8");
    assert.deepEqual(loadLearnConfig(dir), DEFAULT_LEARN_CONFIG);

    writeFileSync(
      resolveConfigPath(dir),
      JSON.stringify({
        autoReload: "yes",
        defaultWorkspaceSkillDir: "   ",
        defaultGlobalSkillDir: 42,
        blockWritesWhileProposing: false,
      }),
      "utf8",
    );
    assert.deepEqual(loadLearnConfig(dir), {
      autoReload: true,
      defaultWorkspaceSkillDir: ".agents/skills",
      defaultGlobalSkillDir: "~/.agents/skills",
      blockWritesWhileProposing: false,
    });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("saveLearnConfig merges patches and persists normalized JSON", () => {
  const dir = mkdtempSync(join(tmpdir(), "pi-learn-config-save-"));
  try {
    const first = saveLearnConfig({ autoReload: false }, dir);
    assert.equal(first.autoReload, false);
    assert.equal(first.defaultWorkspaceSkillDir, ".agents/skills");

    const second = saveLearnConfig({ defaultWorkspaceSkillDir: ".pi/skills" }, dir);
    assert.equal(second.autoReload, false);
    assert.equal(second.defaultWorkspaceSkillDir, ".pi/skills");
    assert.equal(second.blockWritesWhileProposing, true);

    const disk = JSON.parse(readFileSync(resolveConfigPath(dir), "utf8"));
    assert.deepEqual(disk, second);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("expandHomePath and formatDisplayPath handle workspace, home, and external paths", () => {
  const home = "/home/tester";
  const cwd = "/home/tester/work/repo";

  assert.equal(expandHomePath("~/.agents/skills", home), "/home/tester/.agents/skills");
  assert.equal(expandHomePath("~", home), home);
  assert.equal(expandHomePath("/etc/hosts", home), "/etc/hosts");

  assert.equal(formatDisplayPath("/home/tester/work/repo/AGENTS.md", cwd, home), "AGENTS.md");
  assert.equal(
    formatDisplayPath("/home/tester/.agents/skills/foo/SKILL.md", cwd, home),
    "~/.agents/skills/foo/SKILL.md",
  );
  assert.equal(formatDisplayPath("/opt/shared/AGENTS.md", cwd, home), "/opt/shared/AGENTS.md");
});
