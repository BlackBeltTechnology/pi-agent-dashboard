/**
 * What the mounted prompt rail computes: mark placement, the reader's position
 * and preview text. Kept apart from `prompt-rail.ts` so it loads with the
 * code-split rail. See change: add-chat-prompt-rail (D2, D4).
 */
import type { BurstItem } from "./group-tool-bursts.js";
import { asMessage, labelOf, type PromptRailItem, type PromptRailModel, plainText, type RailView } from "./prompt-rail.js";

/** All fields index `PromptRailModel.items`. */
export interface RailPosition {
  current: number | null;
  previous: number | null;
  next: number | null;
  firstVisible: number;
  lastVisible: number;
}

export interface PromptPreview {
  text: string;
  imageOnly: boolean;
  reply: string;
}

const MIN_MARK_SPACING = 5;

export function promptPreview(rows: readonly BurstItem[], model: PromptRailModel, index: number): PromptPreview | null {
  const item = model.items[index];
  const prompt = asMessage(rows[item?.rowIndex ?? -1]);
  if (!prompt || item.kind !== "prompt") return null;
  let reply = "";
  for (let i = item.rowIndex + 1; i < rows.length; i++) {
    const msg = asMessage(rows[i]);
    if (!msg) continue;
    if (msg.role === "user" || msg.role === "historyGap") break;
    // `compact-N` is the synthetic "Session compacted" notice, not a reply.
    if (msg.role === "assistant" && !msg.isStreaming && !msg.id.startsWith("compact-") && msg.content.trim()) reply = msg.content;
  }
  const text = labelOf(prompt);
  return { text, imageOnly: !text && !!prompt.images?.length, reply: plainText(reply) };
}

/** Marks that fit `height`; past that, neighbours share one. */
export function railMarkCount(itemCount: number, height: number): number {
  return Math.min(itemCount, Math.max(2, Math.floor(height / MIN_MARK_SPACING) + 1));
}

export function railMarkOf(index: number, itemCount: number, markCount: number): number {
  if (markCount >= itemCount) return index;
  return Math.round((index / (itemCount - 1)) * (markCount - 1));
}

export function railIndexFromPointer(y: number, height: number, itemCount: number): number {
  if (itemCount <= 1 || height <= 0) return 0;
  const progress = Math.max(0, Math.min(1, y / height));
  return Math.round(progress * (itemCount - 1));
}

export function resolveRailPosition({ items, gapRowIndex }: PromptRailModel, view: RailView): RailPosition {
  const isPrompt = (i: PromptRailItem) => i.kind === "prompt";
  /** Last prompt whose turn covers `row`; none when messages are missing in between. */
  const promptAt = (row: number): number | null => {
    const i = items.findLastIndex((item) => isPrompt(item) && item.rowIndex <= row);
    if (i < 0) return null;
    return gapRowIndex !== null && gapRowIndex > items[i].rowIndex && gapRowIndex <= row ? null : i;
  };
  const chosen = view.chosenKey === null ? -1 : items.findIndex((i) => isPrompt(i) && i.key === view.chosenKey);
  const current = chosen >= 0 ? chosen : promptAt(view.atEnd ? Number.MAX_SAFE_INTEGER : view.topRow);
  const orNull = (i: number) => (i < 0 ? null : i);
  // Without a current prompt, step from the row at the top of the viewport.
  const from = current === null ? view.topRow : items[current].rowIndex;
  return {
    current,
    previous: orNull(items.findLastIndex((i) => isPrompt(i) && (current === null ? i.rowIndex <= from : i.rowIndex < from))),
    next: orNull(items.findIndex((i) => isPrompt(i) && i.rowIndex > from)),
    firstVisible: promptAt(view.topRow) ?? orNull(items.findIndex((i) => i.rowIndex > view.topRow)) ?? items.length,
    lastVisible: items.findLastIndex((i) => i.rowIndex <= view.bottomRow),
  };
}
