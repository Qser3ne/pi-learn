import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import {
  buildLearnTriggerMessage,
  buildLearnWorkflowPrompt,
  loadLearnApplyPrompt,
  loadLearnPrompt,
  resolveUserPromptPath,
} from "../src/prompts.ts";
import type { CustomizationInventory } from "../src/types.ts";

const EMPTY_INVENTORY: CustomizationInventory = {
  cwd: "/tmp/repo",
  workspaceRoot: "/tmp/repo",
  agentDir: "/tmp/agent",
  rules: [],
  skills: [],
};

test("bundled learn prompt encodes 3 standard destinations, ask-when-uncertain protocol, and SKILL.md -> references routing", () => {
  const dir = mkdtempSync(join(tmpdir(), "pi-learn-prompts-"));
  try {
    const prompt = buildLearnWorkflowPrompt({
      inventory: EMPTY_INVENTORY,
      delegatedToPlan: true,
      agentDir: dir,
      homeDir: "/tmp/home",
    });

    assert.match(prompt, /Global `AGENTS\.md`/);
    assert.match(prompt, /Project `AGENTS\.md`/);
    assert.match(prompt, /Project Skill/);
    assert.match(prompt, /almost every turn/i);
    assert.match(prompt, /references\/<topic>\.md/);
    assert.match(prompt, /\.agents\/skills\/<name>\/SKILL\.md/);
    assert.match(prompt, /ask_user_question/);
    assert.match(prompt, /STOP before emitting `<proposed_plan>`/i);
    assert.match(prompt, /# Learning Proposal:/);
    assert.doesNotMatch(prompt, /Standalone Mode Notice/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("buildLearnWorkflowPrompt injects Pre-Selected Target Destination and Mandatory Destination Confirmation", () => {
  const dir = mkdtempSync(join(tmpdir(), "pi-learn-prompts-targets-"));
  try {
    const withTarget = buildLearnWorkflowPrompt({
      targetHint: "project-skill",
      inventory: EMPTY_INVENTORY,
      delegatedToPlan: true,
      agentDir: dir,
      homeDir: "/tmp/home",
    });
    assert.match(withTarget, /Pre-Selected Target Destination/);
    assert.match(withTarget, /project-skill/);
    assert.doesNotMatch(withTarget, /Mandatory Destination Confirmation/);

    const withAsk = buildLearnWorkflowPrompt({
      forceAskTarget: true,
      inventory: EMPTY_INVENTORY,
      delegatedToPlan: true,
      agentDir: dir,
      homeDir: "/tmp/home",
    });
    assert.match(withAsk, /Mandatory Destination Confirmation/);
    assert.match(withAsk, /--ask/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("buildLearnWorkflowPrompt includes standalone notice and explicit lesson focus when provided", () => {
  const dir = mkdtempSync(join(tmpdir(), "pi-learn-prompts-standalone-"));
  try {
    const prompt = buildLearnWorkflowPrompt({
      instruction: "always run vitest with --pool=forks",
      inventory: EMPTY_INVENTORY,
      delegatedToPlan: false,
      agentDir: dir,
      homeDir: "/tmp/home",
    });

    assert.match(prompt, /Standalone Mode Notice/);
    assert.match(prompt, /always run vitest with --pool=forks/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("user prompt overrides under <agentDir>/pi-learn/ take precedence over bundled defaults", () => {
  const dir = mkdtempSync(join(tmpdir(), "pi-learn-prompts-override-"));
  try {
    const overrideLearn = resolveUserPromptPath("learn", dir);
    const overrideApply = resolveUserPromptPath("learn-apply", dir);
    mkdirSync(join(dir, "pi-learn"), { recursive: true });
    writeFileSync(overrideLearn, "Custom learn prompt {{DEFAULT_WORKSPACE_SKILL_DIR}}", "utf8");
    writeFileSync(overrideApply, "Custom apply prompt", "utf8");

    assert.equal(loadLearnPrompt(dir), "Custom learn prompt {{DEFAULT_WORKSPACE_SKILL_DIR}}");
    assert.equal(loadLearnApplyPrompt(dir), "Custom apply prompt");

    const rendered = buildLearnWorkflowPrompt({
      inventory: EMPTY_INVENTORY,
      delegatedToPlan: true,
      agentDir: dir,
    });
    assert.match(rendered, /Custom learn prompt \.agents\/skills/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("buildLearnTriggerMessage never starts with pi-q3-plan subcommands", () => {
  const bare = buildLearnTriggerMessage();
  const thinkingCollision = buildLearnTriggerMessage("thinking about retry loops");
  const internalCollision = buildLearnTriggerMessage("__implement_fresh");

  assert.ok(bare.startsWith("[learn] "));
  assert.ok(thinkingCollision.startsWith("[learn] "));
  assert.ok(internalCollision.startsWith("[learn] "));
  assert.match(thinkingCollision, /thinking about retry loops/);
});
