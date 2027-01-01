import assert from "node:assert/strict";
import { test } from "node:test";
import {
  extractProposal,
  transformLearningProposalMarkdown,
} from "../src/proposal-parser.ts";

test("extractProposal extracts complete block while ignoring fenced example tags", () => {
  const markdown = [
    "Here is the proposal:",
    "",
    "<proposed_plan>",
    "# Learning Proposal: Vitest forks",
    "",
    "```markdown",
    "</proposed_plan>",
    "```",
    "",
    "Target: `AGENTS.md`",
    "</proposed_plan>",
    "",
    "Done.",
  ].join("\n");

  const extracted = extractProposal(markdown);
  assert.ok(extracted);
  assert.match(extracted.proposalText, /# Learning Proposal: Vitest forks/);
  assert.match(extracted.proposalText, /Target: `AGENTS\.md`/);
  assert.equal(extracted.beforeText.trim(), "Here is the proposal:");
  assert.equal(extracted.afterText.trim(), "Done.");
});

test("transformLearningProposalMarkdown formats completed and streaming proposals", () => {
  const complete = transformLearningProposalMarkdown(
    "<proposed_plan>\n# Learning Proposal: Demo\n</proposed_plan>",
    { messageType: "assistant", isStreaming: false },
  );
  assert.match(complete, /\*\*Learning Proposal\*\*/);
  assert.match(complete, /# Learning Proposal: Demo/);
  assert.doesNotMatch(complete, /<proposed_plan>/);

  const streaming = transformLearningProposalMarkdown(
    "Thinking done.\n\n<proposed_plan>\n# Learning Proposal: Partial",
    { messageType: "assistant", isStreaming: true },
  );
  assert.match(streaming, /\*\*Learning Proposal\*\*/);
  assert.match(streaming, /# Learning Proposal: Partial/);
  assert.doesNotMatch(streaming, /<proposed_plan>/);
});
