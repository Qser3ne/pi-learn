import assert from "node:assert/strict";
import { test } from "node:test";
import type { SessionEntry } from "@earendil-works/pi-coding-agent";
import {
  createDefaultState,
  findLatestDeliveredLearnPhase,
  findLatestPlanMode,
  isFreshLearnHandoffPrompt,
  isImplementApprovalPrompt,
  reconstructLearnState,
  supportsMidConvoSystemMessages,
} from "../src/state.ts";
import {
  PLAN_STATE_ENTRY_TYPE,
  STATE_ENTRY_TYPE,
  WORKFLOW_MESSAGE_TYPE,
} from "../src/types.ts";

test("reconstructLearnState restores latest valid pi-learn:state entry", () => {
  const empty = reconstructLearnState([]);
  assert.equal(empty.hasPersistedEntry, false);
  assert.deepEqual(empty.state, createDefaultState());

  const branch = [
    {
      type: "custom",
      id: "1",
      parentId: null,
      timestamp: "2027-01-01T00:00:00Z",
      customType: STATE_ENTRY_TYPE,
      data: {
        phase: "proposing",
        delegatedToPlan: true,
        instruction: "use forks",
        targetHint: "project-agents",
        forceAskTarget: true,
        modifiedPaths: [],
      },
    },
    {
      type: "custom",
      id: "2",
      parentId: "1",
      timestamp: "2027-01-01T00:00:01Z",
      customType: STATE_ENTRY_TYPE,
      data: {
        phase: "applying",
        delegatedToPlan: true,
        targetHint: "project-skill",
        modifiedPaths: ["/a/AGENTS.md", "/a/AGENTS.md"],
      },
    },
  ] as unknown as SessionEntry[];

  const first = reconstructLearnState(branch.slice(0, 1));
  assert.equal(first.state.targetHint, "project-agents");
  assert.equal(first.state.forceAskTarget, true);

  const reconstructed = reconstructLearnState(branch);
  assert.equal(reconstructed.hasPersistedEntry, true);
  assert.equal(reconstructed.state.phase, "applying");
  assert.equal(reconstructed.state.targetHint, "project-skill");
  assert.equal(reconstructed.state.forceAskTarget, undefined);
  assert.deepEqual(reconstructed.state.modifiedPaths, ["/a/AGENTS.md"]);
});

test("findLatestPlanMode reads latest pi-q3-plan:state entry", () => {
  const branch = [
    {
      type: "custom",
      id: "1",
      parentId: null,
      timestamp: "2027-01-01T00:00:00Z",
      customType: PLAN_STATE_ENTRY_TYPE,
      data: { mode: "plan", hasEnteredPlan: true },
    },
    {
      type: "custom",
      id: "2",
      parentId: "1",
      timestamp: "2027-01-01T00:00:01Z",
      customType: PLAN_STATE_ENTRY_TYPE,
      data: { mode: "default", hasEnteredPlan: true },
    },
  ] as unknown as SessionEntry[];

  assert.equal(findLatestPlanMode(branch), "default");
  assert.equal(findLatestPlanMode([]), undefined);
});

test("findLatestDeliveredLearnPhase stops at compaction boundaries", () => {
  const branch = [
    {
      type: "custom_message",
      id: "1",
      parentId: null,
      timestamp: "2027-01-01T00:00:00Z",
      customType: WORKFLOW_MESSAGE_TYPE,
      content: "...",
      display: false,
      details: { phase: "proposing" },
    },
    {
      type: "compaction",
      id: "2",
      parentId: "1",
      timestamp: "2027-01-01T00:00:01Z",
      summary: "compacted",
    },
  ] as unknown as SessionEntry[];

  assert.equal(findLatestDeliveredLearnPhase(branch), undefined);
  assert.equal(findLatestDeliveredLearnPhase(branch.slice(0, 1)), "proposing");
});

test("approval, fresh handoff, and model compat helpers work as expected", () => {
  assert.equal(isImplementApprovalPrompt("Implement the plan."), true);
  assert.equal(isImplementApprovalPrompt("Implement the approved plan saved at `/tmp/p.md`:\n..."), true);
  assert.equal(isImplementApprovalPrompt("Fix the login bug instead"), false);

  assert.equal(
    isFreshLearnHandoffPrompt(
      "Implement the approved plan saved at `/tmp/p.md`:\n\n# Learning Proposal: Vitest forks\n...",
    ),
    true,
  );
  assert.equal(
    isFreshLearnHandoffPrompt(
      "Implement the approved plan saved at `/tmp/p.md`:\n\n# Feature Plan: Auth refactor\n...",
    ),
    false,
  );

  assert.equal(supportsMidConvoSystemMessages({ compat: { supportsMidConvoSystemMessages: true } }), true);
  assert.equal(supportsMidConvoSystemMessages({ compat: { supportsMidConvoSystemMessages: false } }), false);
  assert.equal(supportsMidConvoSystemMessages(undefined), false);
});
