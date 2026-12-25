/**
 * Pure model of the chat prompt rail: which prompts get a mark, where the
 * reader is among them, and what a mark's preview says.
 *
 * Built from the filtered `displayRows`, by position. `turnIndex` is NOT used:
 * it is written only when a turn's usage arrives, and only on the latest user
 * message, so running and steered prompts lack it.
 *
 * See change: add-chat-prompt-rail (D1, D2, D4).
 */
import { isBurst, isGroup } from "./chat-virtual-rows.js";
import type { ChatMessage } from "./event-reducer.js";
import type { BurstItem } from "./group-tool-bursts.js";

export interface PromptRailItem {
  kind: "prompt" | "gap";
  key: string;
  /** Index into `displayRows`. */
  rowIndex: number;
  /** Prompt text for assistive tech; empty for an image-only prompt or a gap. */
  label: string;
}

export interface PromptRailModel {
  items: PromptRailItem[];
  /** Row where messages are missing. Ends the turn before it even when it can no longer load. */
  gapRowIndex: number | null;
}

export interface RailView {
  /** Row covering the top of the viewport. */
  topRow: number;
  bottomRow: number;
  /** The end of the chat is in view. */
  atEnd: boolean;
  /** Row the user jumped to and has not scrolled away from. */
  chosenKey: string | null;
}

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

/** Text is cut to this length before Markdown is stripped. */
const TEXT_CAP = 600;
const MIN_MARK_SPACING = 5;

function plainText(markdown: string): string {
  return markdown
    .slice(0, TEXT_CAP)
    .replace(/\[([^\][]*)\]\([^()]*\)/g, "$1")
    .replace(/[*`>#|~]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function promptText(msg: ChatMessage): string {
  // The raw content of a skill prompt is the expanded skill body.
  if (msg.skill) return plainText([msg.skill.name, msg.skill.args].filter(Boolean).join(" "));
  return plainText(msg.content);
}

/** Message objects are immutable, so a prompt's text is read once. */
const labels = new WeakMap<ChatMessage, string>();
function labelOf(msg: ChatMessage): string {
  let label = labels.get(msg);
  if (label === undefined) {
    label = promptText(msg);
    labels.set(msg, label);
  }
  return label;
}

function asMessage(row: BurstItem | undefined): ChatMessage | null {
  return row && !isBurst(row) && !isGroup(row) ? (row as ChatMessage) : null;
}

/** Ids repeat after a history backfill (each slice counts from `msg-0`), so the timestamp is part of the key. */
export function promptRowKey(msg: Pick<ChatMessage, "id" | "timestamp">): string {
  return `${msg.id}@${msg.timestamp}`;
}

/** Row index of a key from {@link promptRowKey}, or -1. */
export function findPromptRow(rows: readonly BurstItem[], key: string): number {
  return rows.findIndex((row) => {
    const msg = asMessage(row);
    return msg !== null && promptRowKey(msg) === key;
  });
}

function sameModel(a: PromptRailModel, b: PromptRailModel): boolean {
  return (
    a.gapRowIndex === b.gapRowIndex &&
    a.items.length === b.items.length &&
    a.items.every((item, i) => {
      const other = b.items[i];
      return item.key === other.key && item.rowIndex === other.rowIndex && item.label === other.label;
    })
  );
}

/** `previous` is returned as is when nothing changed: `displayRows` gets a new identity on every streamed chunk. */
export function derivePromptRail(rows: readonly BurstItem[], gapLoadable: boolean, previous?: PromptRailModel): PromptRailModel {
  const items: PromptRailItem[] = [];
  let gapRowIndex: number | null = null;
  rows.forEach((row, rowIndex) => {
    const msg = asMessage(row);
    if (msg?.role === "user") {
      items.push({ kind: "prompt", key: promptRowKey(msg), rowIndex, label: labelOf(msg) });
    } else if (msg?.role === "historyGap") {
      gapRowIndex = rowIndex;
      if (gapLoadable) items.push({ kind: "gap", key: promptRowKey(msg), rowIndex, label: "" });
    }
  });
  const model = { items, gapRowIndex };
  return previous && sameModel(previous, model) ? previous : model;
}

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

/** The jumped-to row still sits where the jump left it (viewport px). Re-measured rows above do not release it; real movement does. */
export function holdsPlace(landedAt: number, now: number): boolean {
  return Math.abs(now - landedAt) <= 2;
}
