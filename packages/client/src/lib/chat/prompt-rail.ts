/**
 * Pure model of the chat prompt rail: which prompts get a mark. What only the
 * mounted rail needs lives in `prompt-rail-view.ts`, off the entry chunk.
 *
 * Built from the filtered `displayRows`, by position. `turnIndex` is NOT used:
 * it is written only when a turn's usage arrives, and only on the latest user
 * message, so running and steered prompts lack it.
 *
 * See change: add-chat-prompt-rail (D1).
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

/** Text is cut to this length before Markdown is stripped. */
const TEXT_CAP = 600;

export function plainText(markdown: string): string {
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
export function labelOf(msg: ChatMessage): string {
  let label = labels.get(msg);
  if (label === undefined) {
    label = promptText(msg);
    labels.set(msg, label);
  }
  return label;
}

export function asMessage(row: BurstItem | undefined): ChatMessage | null {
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


/** The jumped-to row still sits where the jump left it (viewport px). Re-measured rows above do not release it; real movement does. */
export function holdsPlace(landedAt: number, now: number): boolean {
  return Math.abs(now - landedAt) <= 2;
}
