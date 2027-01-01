import assert from "node:assert/strict";
import { test } from "node:test";
import type {
  ExtensionContext,
  KeybindingsManager as CodingAgentKeybindingsManager,
  Theme,
} from "@earendil-works/pi-coding-agent";
import { KeybindingsManager, TUI_KEYBINDINGS, type TUI } from "@earendil-works/pi-tui";
import {
  APPROVAL_OPTIONS,
  APPROVAL_TITLE,
  promptStandaloneLearnApproval,
  StandaloneLearnApprovalComponent,
} from "../src/approval-ui.ts";
import type { StandaloneApprovalChoice } from "../src/types.ts";

const fakeTheme = {
  fg: (_color: string, text: string) => text,
  bold: (text: string) => text,
} as unknown as Theme;

test("StandaloneLearnApprovalComponent supports arrow/vim navigation, number keys, Enter, and Esc", () => {
  let chosen: StandaloneApprovalChoice | undefined;
  const comp = new StandaloneLearnApprovalComponent(
    { requestRender() {} } as unknown as TUI,
    fakeTheme,
    new KeybindingsManager(TUI_KEYBINDINGS, {}) as unknown as CodingAgentKeybindingsManager,
    (c) => {
      chosen = c;
    },
  );

  const rendered = comp.render(80).join("\n");
  assert.match(rendered, new RegExp(APPROVAL_TITLE.replace("?", "\\?")));
  assert.equal(comp.getSelectedIndex(), 0);

  comp.handleInput("j");
  assert.equal(comp.getSelectedIndex(), 1);

  comp.handleInput("k");
  assert.equal(comp.getSelectedIndex(), 0);

  comp.handleInput("3");
  assert.equal(chosen, "cancel");

  chosen = undefined;
  comp.handleInput("\u001b");
  assert.equal(chosen, "refine");
});

test("promptStandaloneLearnApproval falls back to ctx.ui.select outside TUI mode", async () => {
  const expectedLabel = `${APPROVAL_OPTIONS[0]!.label} — ${APPROVAL_OPTIONS[0]!.description}`;
  const ctx = {
    hasUI: true,
    mode: "rpc",
    ui: {
      async select(_title: string, options: string[]) {
        assert.equal(options.length, 3);
        return expectedLabel;
      },
    },
  } as unknown as ExtensionContext;

  const result = await promptStandaloneLearnApproval(ctx);
  assert.equal(result, "apply");
});
