import type {
  ExtensionContext,
  KeybindingsManager,
  Theme,
} from "@earendil-works/pi-coding-agent";
import {
  isKeyRelease,
  matchesKey,
  truncateToWidth,
  type Component,
  type TUI,
} from "@earendil-works/pi-tui";
import type { StandaloneApprovalChoice } from "./types.ts";

export interface StandaloneApprovalOption {
  choice: StandaloneApprovalChoice;
  label: string;
  description: string;
}

export const APPROVAL_TITLE = "Apply this learning proposal?";

export const APPROVAL_OPTIONS: readonly StandaloneApprovalOption[] = [
  {
    choice: "apply",
    label: "Yes, apply changes",
    description: "Write/update the proposed rule or skill files and reload",
  },
  {
    choice: "refine",
    label: "No, refine proposal",
    description: "Stay in Learn mode and adjust scope, paths, or wording",
  },
  {
    choice: "cancel",
    label: "Cancel",
    description: "Discard this proposal and exit Learn mode",
  },
] as const;

export class StandaloneLearnApprovalComponent implements Component {
  private selectedIndex = 0;
  private readonly tui: TUI;
  private readonly theme: Theme;
  private readonly keybindings: KeybindingsManager;
  private readonly done: (choice: StandaloneApprovalChoice) => void;

  constructor(
    tui: TUI,
    theme: Theme,
    keybindings: KeybindingsManager,
    done: (choice: StandaloneApprovalChoice) => void,
  ) {
    this.tui = tui;
    this.theme = theme;
    this.keybindings = keybindings;
    this.done = done;
  }

  getSelectedIndex(): number {
    return this.selectedIndex;
  }

  render(width: number): string[] {
    const safeWidth = Math.max(1, width);
    const rule = this.theme.fg("border", "─".repeat(safeWidth));
    const lines: string[] = [
      rule,
      truncateToWidth(this.theme.bold(this.theme.fg("accent", APPROVAL_TITLE)), safeWidth),
      "",
    ];

    for (let i = 0; i < APPROVAL_OPTIONS.length; i++) {
      const option = APPROVAL_OPTIONS[i]!;
      const selected = i === this.selectedIndex;
      const prefix = selected ? this.theme.fg("accent", "› ") : "  ";
      const numberLabel = `${i + 1}. ${option.label}`;
      const mainText = selected
        ? this.theme.bold(this.theme.fg("accent", numberLabel))
        : numberLabel;
      const descText = this.theme.fg("dim", `  ${option.description}`);
      lines.push(truncateToWidth(`${prefix}${mainText}${descText}`, safeWidth));
    }

    lines.push("");
    lines.push(
      truncateToWidth(
        this.theme.fg("dim", "↑↓ navigate · 1-3 select · Enter confirm · Esc refine"),
        safeWidth,
      ),
    );
    lines.push(rule);
    return lines;
  }

  handleInput(data: string): void {
    if (isKeyRelease(data)) return;

    if (
      this.keybindings.matches(data, "tui.select.up") ||
      matchesKey(data, "up") ||
      data === "k"
    ) {
      this.selectedIndex =
        (this.selectedIndex - 1 + APPROVAL_OPTIONS.length) % APPROVAL_OPTIONS.length;
      this.tui.requestRender();
      return;
    }

    if (
      this.keybindings.matches(data, "tui.select.down") ||
      matchesKey(data, "down") ||
      data === "j"
    ) {
      this.selectedIndex = (this.selectedIndex + 1) % APPROVAL_OPTIONS.length;
      this.tui.requestRender();
      return;
    }

    if (data === "1" || data === "2" || data === "3") {
      const index = Number(data) - 1;
      const option = APPROVAL_OPTIONS[index];
      if (option) {
        this.selectedIndex = index;
        this.done(option.choice);
      }
      return;
    }

    if (
      this.keybindings.matches(data, "tui.select.confirm") ||
      matchesKey(data, "enter") ||
      matchesKey(data, "return")
    ) {
      const option = APPROVAL_OPTIONS[this.selectedIndex];
      this.done(option ? option.choice : "refine");
      return;
    }

    if (
      this.keybindings.matches(data, "tui.select.cancel") ||
      matchesKey(data, "escape") ||
      matchesKey(data, "ctrl+c")
    ) {
      this.done("refine");
    }
  }

  invalidate(): void {}
}

export async function promptStandaloneLearnApproval(
  ctx: ExtensionContext,
): Promise<StandaloneApprovalChoice> {
  if (!ctx.hasUI) {
    return "refine";
  }

  if (ctx.mode === "tui") {
    const result = await ctx.ui.custom<StandaloneApprovalChoice>(
      (tui, theme, keybindings, done) =>
        new StandaloneLearnApprovalComponent(tui, theme, keybindings, done),
    );
    return result ?? "refine";
  }

  const labels = APPROVAL_OPTIONS.map((option) => `${option.label} — ${option.description}`);
  const picked = await ctx.ui.select(APPROVAL_TITLE, labels);
  if (!picked) {
    return "refine";
  }
  const index = labels.indexOf(picked);
  return index >= 0 ? APPROVAL_OPTIONS[index]!.choice : "refine";
}
