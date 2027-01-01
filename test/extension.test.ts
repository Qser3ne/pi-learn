import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import type {
  ExtensionAPI,
  ExtensionCommandContext,
  ExtensionContext,
  SessionEntry,
  SlashCommandInfo,
} from "@earendil-works/pi-coding-agent";
import { saveLearnConfig } from "../src/config.ts";
import { createLearnExtension, parseLearnCommandArgs } from "../src/index.ts";
import {
  INTERNAL_RELOAD_ARG,
  PLAN_IMPLEMENT_MESSAGE,
  PLAN_STATE_ENTRY_TYPE,
  STATE_ENTRY_TYPE,
  WORKFLOW_MESSAGE_TYPE,
  type StandaloneApprovalChoice,
} from "../src/types.ts";

interface HarnessOptions {
  cwd: string;
  agentDir: string;
  homeDir: string;
  hasPlanCommand?: boolean;
  isIdle?: boolean;
  model?: {
    compat?: { supportsMidConvoSystemMessages?: boolean };
  };
  standaloneChoice?: StandaloneApprovalChoice;
  initialBranch?: SessionEntry[];
}

function createHarness(opts: HarnessOptions) {
  const handlers = new Map<string, Array<(event: any, ctx: any) => any>>();
  const commands = new Map<
    string,
    {
      description?: string;
      getArgumentCompletions?: (prefix: string) => any;
      handler: (args: string, ctx: ExtensionCommandContext) => Promise<void> | void;
    }
  >();
  const markdownTransformers: Array<(md: string, ctx: any) => string> = [];
  const sentUserMessages: Array<{ content: string; options?: Record<string, unknown> }> = [];
  const notifications: Array<{ message: string; type?: string }> = [];
  const branch: SessionEntry[] = [...(opts.initialBranch ?? [])];
  let reloadCalls = 0;
  let idle = opts.isIdle ?? true;
  let nextId = 100;

  const ui = {
    theme: { fg: (_c: string, s: string) => s, bold: (s: string) => s },
    notify(message: string, type?: string) {
      notifications.push({ message, type });
    },
    async select(_title: string, labels: string[]) {
      const choice = opts.standaloneChoice ?? "apply";
      if (choice === "apply") return labels[0];
      if (choice === "refine") return labels[1];
      return labels[2];
    },
    async custom<T>() {
      return (opts.standaloneChoice ?? "apply") as unknown as T;
    },
  };

  const sessionManager = {
    getBranch: () => branch,
  };

  const baseCtx = {
    cwd: opts.cwd,
    hasUI: true,
    mode: "rpc",
    ui,
    model: opts.model ?? { compat: { supportsMidConvoSystemMessages: true } },
    sessionManager,
    isIdle: () => idle,
    async reload() {
      reloadCalls++;
    },
  } as unknown as ExtensionCommandContext;

  const pi = {
    on(event: string, handler: (e: any, c: any) => any) {
      const list = handlers.get(event) ?? [];
      list.push(handler);
      handlers.set(event, list);
      return () => {};
    },
    registerCommand(name: string, def: any) {
      commands.set(name, def);
    },
    registerMarkdownTransformer(fn: any) {
      markdownTransformers.push(fn);
    },
    getCommands(): SlashCommandInfo[] {
      const list: SlashCommandInfo[] = [];
      if (opts.hasPlanCommand ?? true) {
        list.push({
          name: "plan",
          source: "extension",
          sourceInfo: { path: "pi-q3-plan" } as any,
        });
      }
      return list;
    },
    appendEntry(customType: string, data?: unknown) {
      branch.push({
        type: "custom",
        id: String(++nextId),
        parentId: branch.length > 0 ? branch[branch.length - 1]!.id : null,
        timestamp: new Date().toISOString(),
        customType,
        data,
      } as unknown as SessionEntry);
    },
    sendUserMessage(content: string, options?: Record<string, unknown>) {
      sentUserMessages.push({ content, options });
    },
  } as unknown as ExtensionAPI;

  const ext = createLearnExtension({
    agentDir: opts.agentDir,
    homeDir: opts.homeDir,
  });
  ext(pi);

  async function emit(eventName: string, event: any = {}) {
    const list = handlers.get(eventName) ?? [];
    let lastResult: any;
    for (const fn of list) {
      const res = await fn(event, baseCtx as ExtensionContext);
      if (res !== undefined) lastResult = res;
    }
    return lastResult;
  }

  async function runLearn(args = "") {
    const cmd = commands.get("learn");
    assert.ok(cmd, "expected /learn command to be registered");
    await cmd.handler(args, baseCtx);
  }

  function pushPlanMode(mode: "plan" | "default") {
    branch.push({
      type: "custom",
      id: String(++nextId),
      parentId: branch.length > 0 ? branch[branch.length - 1]!.id : null,
      timestamp: new Date().toISOString(),
      customType: PLAN_STATE_ENTRY_TYPE,
      data: { mode, hasEnteredPlan: true },
    } as unknown as SessionEntry);
  }

  function pushAssistantMessage(text: string, stopReason = "stop") {
    branch.push({
      type: "message",
      id: String(++nextId),
      parentId: branch.length > 0 ? branch[branch.length - 1]!.id : null,
      timestamp: new Date().toISOString(),
      message: {
        role: "assistant",
        content: [{ type: "text", text }],
        stopReason,
      },
    } as unknown as SessionEntry);
  }

  function pushWorkflowCustomMessage(phase: "idle" | "proposing" | "applying") {
    branch.push({
      type: "custom_message",
      id: String(++nextId),
      parentId: branch.length > 0 ? branch[branch.length - 1]!.id : null,
      timestamp: new Date().toISOString(),
      customType: WORKFLOW_MESSAGE_TYPE,
      content: "<learn_workflow>...</learn_workflow>",
      display: false,
      details: { phase },
    } as unknown as SessionEntry);
  }

  return {
    emit,
    runLearn,
    pushPlanMode,
    pushAssistantMessage,
    pushWorkflowCustomMessage,
    setIdle(value: boolean) {
      idle = value;
    },
    get reloadCalls() {
      return reloadCalls;
    },
    sentUserMessages,
    notifications,
    branch,
    markdownTransformers,
  };
}

test("pi-q3-plan integrated lifecycle: /learn -> Plan mode -> write block -> approve -> multi-file skill + references -> auto reload", async () => {
  const root = mkdtempSync(join(tmpdir(), "pi-learn-e2e-"));
  const cwd = join(root, "repo");
  const homeDir = join(root, "home");
  const agentDir = join(homeDir, ".pi", "agent");
  mkdirSync(join(cwd, ".git"), { recursive: true });
  mkdirSync(agentDir, { recursive: true });
  writeFileSync(join(cwd, "AGENTS.md"), "# Existing Rules\n", "utf8");

  try {
    const h = createHarness({ cwd, agentDir, homeDir, hasPlanCommand: true });
    await h.emit("session_start");

    // 1. Trigger /learn with instruction
    await h.runLearn("thinking about database lock debugging");
    assert.equal(h.sentUserMessages.length, 1);
    assert.equal(h.sentUserMessages[0]!.options?.expandPromptTemplates, true);
    assert.match(
      h.sentUserMessages[0]!.content,
      /^\/plan \[learn\] Capture this lesson as a durable rule or skill: thinking about database lock debugging$/,
    );

    // 2. Simulate pi-q3-plan entering Plan mode and starting the run
    h.pushPlanMode("plan");
    const sections: Record<string, string> = {};
    await h.emit("before_agent_start", {
      type: "before_agent_start",
      messageType: "user",
      prompt: "[learn] Capture this lesson...",
      systemPromptOptions: { sections, contextFiles: [{ path: join(cwd, "AGENTS.md") }], skills: [] },
    });
    assert.ok(sections.learn_workflow, "expected learn_workflow system section");
    assert.match(sections.learn_workflow, /AGENTS\.md/);
    assert.match(sections.learn_workflow, /references\/<topic>\.md/);

    // 3. Proposing phase blocks write and edit tool calls
    const writeBlocked = await h.emit("tool_call", {
      type: "tool_call",
      toolName: "write",
      input: { path: "AGENTS.md", content: "premature" },
    });
    assert.equal(writeBlocked?.block, true);

    const readAllowed = await h.emit("tool_call", {
      type: "tool_call",
      toolName: "read",
      input: { path: "AGENTS.md" },
    });
    assert.equal(readAllowed, undefined);

    // 4. Simulate pi-q3-plan approval: exits Plan mode -> sends "Implement the plan."
    h.pushPlanMode("default");
    await h.emit("before_agent_start", {
      type: "before_agent_start",
      messageType: "user",
      prompt: PLAN_IMPLEMENT_MESSAGE,
      systemPromptOptions: { sections },
    });
    assert.match(sections.learn_workflow, /Apply Approved Learning Proposal/);

    // Write is now unblocked
    const writeAllowed = await h.emit("tool_call", {
      type: "tool_call",
      toolName: "write",
      input: { path: ".agents/skills/db-locks/SKILL.md", content: "..." },
    });
    assert.equal(writeAllowed, undefined);

    // 5. Simulate writing SKILL.md first (before references/deadlocks.md exists)
    const skillDir = join(cwd, ".agents", "skills", "db-locks");
    mkdirSync(join(skillDir, "references"), { recursive: true });
    const skillFile = join(skillDir, "SKILL.md");
    writeFileSync(
      skillFile,
      [
        "---",
        "name: db-locks",
        "description: Diagnose PostgreSQL locks. Use when queries hang or deadlock.",
        "---",
        "# DB Locks",
        "See `references/deadlocks.md` for deadlock graph analysis.",
      ].join("\n"),
      "utf8",
    );

    const skillToolRes = await h.emit("tool_result", {
      type: "tool_result",
      toolName: "write",
      input: { path: ".agents/skills/db-locks/SKILL.md" },
      content: [{ type: "text", text: "Wrote file" }],
      isError: false,
    });
    assert.ok(skillToolRes?.content?.some((c: any) => c.text.includes("references/deadlocks.md")));

    // Now write the referenced file before settling
    const refFile = join(skillDir, "references", "deadlocks.md");
    writeFileSync(refFile, "# Deadlock analysis\n", "utf8");
    await h.emit("tool_result", {
      type: "tool_result",
      toolName: "write",
      input: { path: ".agents/skills/db-locks/references/deadlocks.md" },
      content: [{ type: "text", text: "Wrote reference" }],
      isError: false,
    });

    // 6. Settle -> resets to idle and dispatches /learn __reload
    await h.emit("agent_settled", { type: "agent_settled", aborted: false });
    assert.equal(
      h.notifications.some((n) => n.type === "warning"),
      false,
      "no dangling reference warning once references/deadlocks.md exists",
    );
    assert.equal(h.sentUserMessages.length, 2);
    assert.equal(h.sentUserMessages[1]!.content, `/learn ${INTERNAL_RELOAD_ARG}`);
    assert.equal(h.sentUserMessages[1]!.options?.expandPromptTemplates, true);

    // 7. Execute /learn __reload -> triggers ctx.reload()
    await h.runLearn(INTERNAL_RELOAD_ARG);
    assert.equal(h.reloadCalls, 1);

    // Verify persisted state is back to idle before reload
    const stateEntries = h.branch.filter(
      (e) => e.type === "custom" && e.customType === STATE_ENTRY_TYPE,
    );
    const lastState = (stateEntries[stateEntries.length - 1] as any).data;
    assert.equal(lastState.phase, "idle");
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("fresh-session handoff from pi-q3-plan Choice 2 activates applying and auto-reloads", async () => {
  const root = mkdtempSync(join(tmpdir(), "pi-learn-fresh-"));
  const cwd = join(root, "repo");
  const homeDir = join(root, "home");
  const agentDir = join(homeDir, ".pi", "agent");
  mkdirSync(cwd, { recursive: true });
  mkdirSync(agentDir, { recursive: true });

  try {
    const h = createHarness({ cwd, agentDir, homeDir, hasPlanCommand: true });
    await h.emit("session_start");

    const sections: Record<string, string> = {};
    await h.emit("before_agent_start", {
      type: "before_agent_start",
      messageType: "user",
      prompt:
        "Implement the approved plan saved at `/tmp/plan.md`:\n\n# Learning Proposal: Always use forks\n\nUpdate AGENTS.md.",
      systemPromptOptions: { sections },
    });
    assert.match(sections.learn_workflow, /Apply Approved Learning Proposal/);

    writeFileSync(join(cwd, "AGENTS.md"), "# Rules\n- Always use --pool=forks\n", "utf8");
    await h.emit("tool_result", {
      type: "tool_result",
      toolName: "write",
      input: { path: "AGENTS.md" },
      content: [{ type: "text", text: "ok" }],
      isError: false,
    });

    await h.emit("agent_settled", { type: "agent_settled", aborted: false });
    assert.equal(h.sentUserMessages.length, 1);
    assert.equal(h.sentUserMessages[0]!.content, `/learn ${INTERNAL_RELOAD_ARG}`);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("manual Shift+Tab exit from Plan mode resets learn workflow to idle and unblocks writes", async () => {
  const root = mkdtempSync(join(tmpdir(), "pi-learn-exit-"));
  const cwd = join(root, "repo");
  const homeDir = join(root, "home");
  const agentDir = join(homeDir, ".pi", "agent");
  mkdirSync(cwd, { recursive: true });
  mkdirSync(agentDir, { recursive: true });

  try {
    const h = createHarness({ cwd, agentDir, homeDir, hasPlanCommand: true });
    await h.emit("session_start");
    await h.runLearn("");
    h.pushPlanMode("plan");

    // User manually exits Plan mode and asks a regular coding question
    h.pushPlanMode("default");
    const sections: Record<string, string> = { learn_workflow: "stale" };
    await h.emit("before_agent_start", {
      type: "before_agent_start",
      messageType: "user",
      prompt: "Actually never mind, fix src/app.ts",
      systemPromptOptions: { sections },
    });

    assert.equal(sections.learn_workflow, undefined);
    const writeCheck = await h.emit("tool_call", {
      type: "tool_call",
      toolName: "edit",
      input: { path: "src/app.ts" },
    });
    assert.equal(writeCheck, undefined);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("aborted applying run does not reload, and autoReload=false notifies instead of reloading", async () => {
  const root = mkdtempSync(join(tmpdir(), "pi-learn-abort-"));
  const cwd = join(root, "repo");
  const homeDir = join(root, "home");
  const agentDir = join(homeDir, ".pi", "agent");
  mkdirSync(cwd, { recursive: true });
  mkdirSync(agentDir, { recursive: true });

  try {
    const h = createHarness({ cwd, agentDir, homeDir, hasPlanCommand: true });
    await h.emit("session_start");
    await h.runLearn("rule 1");
    h.pushPlanMode("default");
    await h.emit("before_agent_start", {
      type: "before_agent_start",
      messageType: "user",
      prompt: PLAN_IMPLEMENT_MESSAGE,
      systemPromptOptions: { sections: {} },
    });
    await h.emit("tool_result", {
      type: "tool_result",
      toolName: "write",
      input: { path: "AGENTS.md" },
      content: [{ type: "text", text: "ok" }],
      isError: false,
    });

    // Aborted apply -> no reload
    await h.emit("agent_settled", { type: "agent_settled", aborted: true });
    assert.equal(h.sentUserMessages.length, 1);

    // Disable autoReload -> notify instead of /learn __reload
    saveLearnConfig({ autoReload: false }, agentDir);
    await h.runLearn("rule 2");
    h.pushPlanMode("default");
    await h.emit("before_agent_start", {
      type: "before_agent_start",
      messageType: "user",
      prompt: PLAN_IMPLEMENT_MESSAGE,
      systemPromptOptions: { sections: {} },
    });
    await h.emit("tool_result", {
      type: "tool_result",
      toolName: "write",
      input: { path: "AGENTS.md" },
      content: [{ type: "text", text: "ok" }],
      isError: false,
    });
    await h.emit("agent_settled", { type: "agent_settled", aborted: false });
    assert.equal(h.sentUserMessages.length, 2);
    assert.ok(h.notifications.some((n) => n.message.includes("Run /reload")));
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("standalone fallback mode (without pi-q3-plan) renders card, prompts approval, applies, and reloads", async () => {
  const root = mkdtempSync(join(tmpdir(), "pi-learn-standalone-"));
  const cwd = join(root, "repo");
  const homeDir = join(root, "home");
  const agentDir = join(homeDir, ".pi", "agent");
  mkdirSync(cwd, { recursive: true });
  mkdirSync(agentDir, { recursive: true });

  try {
    const h = createHarness({
      cwd,
      agentDir,
      homeDir,
      hasPlanCommand: false,
      standaloneChoice: "apply",
    });
    await h.emit("session_start");

    await h.runLearn("always pass --frozen-lockfile");
    assert.equal(h.sentUserMessages.length, 1);
    assert.ok(!h.sentUserMessages[0]!.content.startsWith("/plan "));

    // Markdown transformer formats card in standalone mode
    const rendered = h.markdownTransformers[0]!(
      "<proposed_plan>\n# Learning Proposal: Lockfile\n</proposed_plan>",
      { messageType: "assistant", isStreaming: false },
    );
    assert.match(rendered, /\*\*Learning Proposal\*\*/);

    // Assistant outputs proposal -> agent_settled prompts approval -> sends implement message
    h.pushAssistantMessage("<proposed_plan>\n# Learning Proposal: Lockfile\n</proposed_plan>");
    await h.emit("agent_settled", { type: "agent_settled", aborted: false });
    assert.equal(h.sentUserMessages.length, 2);
    assert.equal(h.sentUserMessages[1]!.content, PLAN_IMPLEMENT_MESSAGE);

    // Applying writes file and triggers reload
    await h.emit("tool_result", {
      type: "tool_result",
      toolName: "edit",
      input: { path: "AGENTS.md" },
      content: [{ type: "text", text: "ok" }],
      isError: false,
    });
    await h.emit("agent_settled", { type: "agent_settled", aborted: false });
    assert.equal(h.sentUserMessages[2]!.content, `/learn ${INTERNAL_RELOAD_ARG}`);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("non-mid-convo-system models (e.g., Gemini) receive hidden custom_message once per phase", async () => {
  const root = mkdtempSync(join(tmpdir(), "pi-learn-gemini-"));
  const cwd = join(root, "repo");
  const homeDir = join(root, "home");
  const agentDir = join(homeDir, ".pi", "agent");
  mkdirSync(cwd, { recursive: true });
  mkdirSync(agentDir, { recursive: true });

  try {
    const h = createHarness({
      cwd,
      agentDir,
      homeDir,
      hasPlanCommand: true,
      model: { compat: { supportsMidConvoSystemMessages: false } },
    });
    await h.emit("session_start");
    await h.runLearn("");
    h.pushPlanMode("plan");

    const first = await h.emit("before_agent_start", {
      type: "before_agent_start",
      messageType: "user",
      prompt: "[learn] Reflect...",
      systemPromptOptions: { sections: {} },
    });
    assert.equal(first?.message?.customType, WORKFLOW_MESSAGE_TYPE);
    assert.equal(first?.message?.display, false);
    assert.equal(first?.message?.details?.phase, "proposing");

    // Simulate Pi persisting that custom_message; second proposing turn should NOT re-inject
    h.pushWorkflowCustomMessage("proposing");
    const second = await h.emit("before_agent_start", {
      type: "before_agent_start",
      messageType: "user",
      prompt: "Make it global instead",
      systemPromptOptions: { sections: {} },
    });
    assert.equal(second, undefined);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("subcommands /learn status, /learn config, and /learn cancel behave cleanly without colliding with instructions", async () => {
  const root = mkdtempSync(join(tmpdir(), "pi-learn-cmds-"));
  const cwd = join(root, "repo");
  const homeDir = join(root, "home");
  const agentDir = join(homeDir, ".pi", "agent");
  mkdirSync(cwd, { recursive: true });
  mkdirSync(agentDir, { recursive: true });

  try {
    const h = createHarness({ cwd, agentDir, homeDir, hasPlanCommand: true });
    await h.emit("session_start");

    await h.runLearn("status");
    assert.equal(h.sentUserMessages.length, 0);
    assert.ok(h.notifications.some((n) => n.message.includes("pi-q3-plan: detected")));

    await h.runLearn("config autoReload off");
    assert.equal(h.sentUserMessages.length, 0);
    assert.ok(h.notifications.some((n) => n.message.includes("autoReload set to off")));

    // Instruction starting with "config" that isn't a valid config key is treated as a lesson!
    await h.runLearn("config files must always use 2-space indentation");
    assert.equal(h.sentUserMessages.length, 1);
    assert.match(h.sentUserMessages[0]!.content, /config files must always use 2-space indentation/);

    await h.runLearn("cancel");
    assert.ok(h.notifications.some((n) => n.message.includes("cancelled")));
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("destination flags --target and --ask parse cleanly, inject prompt guidance, and reject invalid targets", async () => {
  assert.deepEqual(parseLearnCommandArgs("--target project-skill db lock tips"), {
    targetHint: "project-skill",
    instruction: "db lock tips",
  });
  assert.deepEqual(parseLearnCommandArgs("-t=global-agents always answer in Chinese"), {
    targetHint: "global-agents",
    instruction: "always answer in Chinese",
  });
  assert.deepEqual(parseLearnCommandArgs("--ask capture retry rules"), {
    forceAskTarget: true,
    instruction: "capture retry rules",
  });
  assert.match(parseLearnCommandArgs("--target global-skill foo").error ?? "", /Invalid --target/);

  const root = mkdtempSync(join(tmpdir(), "pi-learn-flags-"));
  const cwd = join(root, "repo");
  const homeDir = join(root, "home");
  const agentDir = join(homeDir, ".pi", "agent");
  mkdirSync(cwd, { recursive: true });
  mkdirSync(agentDir, { recursive: true });

  try {
    const h = createHarness({ cwd, agentDir, homeDir, hasPlanCommand: true });
    await h.emit("session_start");

    // Invalid target warns and does not dispatch
    await h.runLearn("--target invalid-dest foo");
    assert.equal(h.sentUserMessages.length, 0);
    assert.ok(h.notifications.some((n) => n.type === "warning" && n.message.includes("Invalid --target")));

    // Valid --target injects Pre-Selected Target Destination
    await h.runLearn("--target project-agents always run vitest with --pool=forks");
    assert.equal(h.sentUserMessages.length, 1);
    assert.match(h.sentUserMessages[0]!.content, /always run vitest with --pool=forks$/);
    h.pushPlanMode("plan");
    const sections1: Record<string, string> = {};
    await h.emit("before_agent_start", {
      type: "before_agent_start",
      messageType: "user",
      prompt: "[learn] ...",
      systemPromptOptions: { sections: sections1 },
    });
    assert.match(sections1.learn_workflow ?? "", /Pre-Selected Target Destination/);
    assert.match(sections1.learn_workflow ?? "", /project-agents/);

    // --ask injects Mandatory Destination Confirmation
    await h.runLearn("cancel");
    await h.runLearn("--ask save docker debugging notes");
    h.pushPlanMode("plan");
    const sections2: Record<string, string> = {};
    await h.emit("before_agent_start", {
      type: "before_agent_start",
      messageType: "user",
      prompt: "[learn] ...",
      systemPromptOptions: { sections: sections2 },
    });
    assert.match(sections2.learn_workflow ?? "", /Mandatory Destination Confirmation/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
