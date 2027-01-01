import type { MarkdownTransformContext } from "@earendil-works/pi-coding-agent";

export interface ExtractedProposal {
  proposalText: string;
  beforeText: string;
  afterText: string;
  openLineIndex: number;
  closeLineIndex: number;
}

interface FenceState {
  markerChar: "`" | "~";
  markerLength: number;
}

const OPEN_TAG = "<proposed_plan>";
const CLOSE_TAG = "</proposed_plan>";

function updateFenceState(line: string, current: FenceState | null): FenceState | null {
  const trimmed = line.trimStart();
  if (!current) {
    const openMatch = /^(`{3,}|~{3,})/.exec(trimmed);
    if (!openMatch) return null;
    const fence = openMatch[1]!;
    return {
      markerChar: fence[0] as "`" | "~",
      markerLength: fence.length,
    };
  }
  const closePattern = current.markerChar === "`" ? /^`{3,}\s*$/ : /^~{3,}\s*$/;
  if (closePattern.test(trimmed)) {
    const length = trimmed.trimEnd().length;
    if (length >= current.markerLength) {
      return null;
    }
  }
  return current;
}

/**
 * Extract the first complete `<proposed_plan>...</proposed_plan>` block whose tags
 * appear on their own lines outside fenced code blocks.
 */
export function extractProposal(markdown: string): ExtractedProposal | null {
  const lines = markdown.split(/\r?\n/);
  let fence: FenceState | null = null;
  let openLineIndex = -1;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    const trimmed = line.trim();

    if (openLineIndex === -1) {
      if (!fence && trimmed === OPEN_TAG) {
        openLineIndex = i;
        continue;
      }
      fence = updateFenceState(line, fence);
      continue;
    }

    if (!fence && trimmed === CLOSE_TAG) {
      const proposalText = lines.slice(openLineIndex + 1, i).join("\n").trim();
      if (!proposalText) return null;
      return {
        proposalText,
        beforeText: lines.slice(0, openLineIndex).join("\n"),
        afterText: lines.slice(i + 1).join("\n"),
        openLineIndex,
        closeLineIndex: i,
      };
    }

    fence = updateFenceState(line, fence);
  }

  return null;
}

function findStreamingOpenTagLine(lines: string[]): number {
  let fence: FenceState | null = null;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    if (!fence && line.trim() === OPEN_TAG) {
      return i;
    }
    fence = updateFenceState(line, fence);
  }
  return -1;
}

function formatProposalHeader(): string {
  return "---\n**Learning Proposal**\n";
}

function formatProposalFooter(): string {
  return "\n---";
}

/**
 * Standalone fallback Markdown transformer for `<proposed_plan>` blocks.
 * When `pi-q3-plan` is active (`delegatedToPlan === true`), `index.ts` skips this
 * so `pi-q3-plan`'s native renderer handles the card cleanly without double-formatting.
 */
export function transformLearningProposalMarkdown(
  markdown: string,
  context: Pick<MarkdownTransformContext, "messageType" | "isStreaming">,
): string {
  if (context.messageType !== "assistant") return markdown;
  if (!markdown.includes(OPEN_TAG)) return markdown;

  const extracted = extractProposal(markdown);
  if (extracted) {
    const parts: string[] = [];
    const before = extracted.beforeText.trimEnd();
    const after = extracted.afterText.trimStart();

    if (before.length > 0) {
      parts.push(before);
    }
    parts.push(`${formatProposalHeader()}\n${extracted.proposalText}${formatProposalFooter()}`);
    if (after.length > 0) {
      parts.push(after);
    }
    return parts.join("\n\n");
  }

  if (context.isStreaming) {
    const lines = markdown.split(/\r?\n/);
    const openLineIndex = findStreamingOpenTagLine(lines);
    if (openLineIndex !== -1) {
      const before = lines.slice(0, openLineIndex).join("\n").trimEnd();
      const body = lines.slice(openLineIndex + 1).join("\n").replace(/^\n+/, "");
      const header =
        body.length > 0
          ? `${formatProposalHeader()}\n${body}`
          : formatProposalHeader().trimEnd();
      return before.length > 0 ? `${before}\n\n${header}` : header;
    }
  }

  return markdown;
}
