/**
 * Wire bounds for a context breakdown: 200-char strings, per-list caps with a
 * `(+N more)` fold, then a UTF-8 size-driven fold to 64 KiB. Never folds the
 * `other` block; `counts` stay unfolded. Limits come from shared.
 * See change: add-context-breakdown-view (design D7).
 */
import type { ContextBreakdownMessage } from "@blackbelt-technology/pi-dashboard-shared/protocol.js";
import {
  CONTEXT_BREAKDOWN_CAPS,
  CONTEXT_BREAKDOWN_MAX_BYTES,
  CONTEXT_BREAKDOWN_MAX_STRING,
} from "@blackbelt-technology/pi-dashboard-shared/context-breakdown.js";

/** Truncate to ≤ 200 chars, keeping the first 199 and appending `…`. */
export function boundString(s: string): string {
  if (s.length <= CONTEXT_BREAKDOWN_MAX_STRING) return s;
  let end = CONTEXT_BREAKDOWN_MAX_STRING - 1;
  // Never split a surrogate pair (emoji etc.) — drop the dangling high half.
  const last = s.charCodeAt(end - 1);
  if (last >= 0xd800 && last <= 0xdbff) end -= 1;
  return `${s.slice(0, end)}…`;
}

type ListKey = "tools" | "skills" | "contextFiles" | "systemBlocks";
type Entry = { chars: number; folded?: true; [k: string]: unknown };

interface ListState {
  key: ListKey;
  cap: number;
  entries: Entry[];
  bytes: number[];
  /** Candidate indexes (never `other`), smallest chars first. */
  order: number[];
  removed: number;
  removedChars: number;
  keptBytes: number;
}

const byteLen = (v: unknown) => Buffer.byteLength(JSON.stringify(v), "utf8");

function foldEntry(key: ListKey, n: number, chars: number): Entry {
  const label = `(+${n} more)`;
  switch (key) {
    case "tools": return { name: label, kind: "unknown", chars, folded: true };
    case "skills": return { name: label, chars, folded: true };
    case "contextFiles": return { path: label, chars, folded: true };
    default: return { label, kind: "section", chars, folded: true };
  }
}

function boundEntryStrings(key: ListKey, e: Entry): Entry {
  const out: Entry = { ...e };
  for (const f of ["name", "package", "path", "label"]) {
    if (typeof out[f] === "string") out[f] = boundString(out[f] as string);
  }
  void key;
  return out;
}

function makeState(key: ListKey, raw: Entry[]): ListState {
  const entries = raw.map((e) => boundEntryStrings(key, e));
  const bytes = entries.map(byteLen);
  const order = entries
    .map((_, i) => i)
    .filter((i) => !(key === "systemBlocks" && entries[i]!.kind === "other"))
    .sort((a, b) => entries[a]!.chars - entries[b]!.chars || b - a);
  return {
    key,
    cap: CONTEXT_BREAKDOWN_CAPS[key],
    entries,
    bytes,
    order,
    removed: 0,
    removedChars: 0,
    keptBytes: bytes.reduce((a, b) => a + b, 0),
  };
}

function removeSmallest(s: ListState, count: number): void {
  for (let i = 0; i < count && s.removed < s.order.length; i++) {
    const idx = s.order[s.removed++]!;
    s.removedChars += s.entries[idx]!.chars;
    s.keptBytes -= s.bytes[idx]!;
  }
}

const visibleCount = (s: ListState) => s.entries.length - s.removed + (s.removed > 0 ? 1 : 0);

function listBytes(s: ListState): number {
  const n = visibleCount(s);
  if (n === 0) return 0;
  const fold = s.removed > 0 ? byteLen(foldEntry(s.key, s.removed, s.removedChars)) : 0;
  return s.keptBytes + fold + (n - 1);
}

function materialize(s: ListState): Entry[] {
  const gone = new Set(s.order.slice(0, s.removed));
  const out = s.entries.filter((_, i) => !gone.has(i));
  if (s.removed > 0) out.push(foldEntry(s.key, s.removed, s.removedChars));
  return out;
}

export function applyBounds(msg: ContextBreakdownMessage): ContextBreakdownMessage {
  const states: ListState[] = (["tools", "skills", "contextFiles", "systemBlocks"] as const).map((k) =>
    makeState(k, msg[k] as unknown as Entry[]),
  );

  // Per-list caps: keep cap-1 + a fold entry.
  for (const s of states) {
    const removable = s.entries.length > s.cap ? s.entries.length - (s.cap - 1) : 0;
    removeSmallest(s, removable);
  }

  const envelope = (): ContextBreakdownMessage => ({
    ...msg,
    ...(msg.model !== undefined ? { model: boundString(msg.model) } : {}),
    tools: [], skills: [], contextFiles: [], systemBlocks: [],
  });
  const envBytes = byteLen(envelope());
  const total = () => envBytes + states.reduce((a, s) => a + listBytes(s), 0);

  // Size fold: smallest entries of the longest list, tracked arithmetically.
  while (total() > CONTEXT_BREAKDOWN_MAX_BYTES) {
    const candidates = states.filter((s) => s.removed < s.order.length);
    if (candidates.length === 0) break;
    candidates.sort((a, b) => visibleCount(b) - visibleCount(a));
    const longest = candidates[0]!;
    const next = candidates[1] ? visibleCount(candidates[1]) : 0;
    const excess = total() - CONTEXT_BREAKDOWN_MAX_BYTES;
    // Batch while this list stays the longest; at least one entry per round.
    let k = 0;
    let freed = 0;
    const maxK = Math.max(1, visibleCount(longest) - next);
    while (k < maxK && freed < excess && longest.removed + k < longest.order.length) {
      freed += longest.bytes[longest.order[longest.removed + k]!]! + 1;
      k++;
    }
    removeSmallest(longest, Math.max(1, k));
  }

  const out: ContextBreakdownMessage = { ...envelope() };
  for (const s of states) (out as unknown as Record<string, Entry[]>)[s.key] = materialize(s);
  return out;
}
