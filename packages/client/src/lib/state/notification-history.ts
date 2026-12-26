/**
 * Toast history — the "Recent" section of the notification center. `notificationStack.push` feeds it;
 * the stack's own list and timers do not know it.
 *
 * - One banner is one record. An in-place update changes its record; a changed text or variant makes
 *   it the newest one and unseen again.
 * - The history belongs to ONE server and ONE user. Until `bind` names them, new records wait in
 *   memory (listed, without an unseen mark) and nothing is read from storage. A different owner
 *   drops everything stored for the earlier one.
 * - Kept in `sessionStorage` (tab lifetime, text only). Without working storage it is in memory.
 * - `recordKey` marks a banner that the server replays (plugin toasts). A known key is never recorded
 *   again, also after a reload or `clear()`. Only a hash of the key is stored.
 *
 * See change: centralize-notification-center (D1–D4).
 */
import { useSyncExternalStore } from "react";
import type { StackEntryInput } from "./notification-stack.js";

export const HISTORY_STORAGE_KEY = "dashboard:notification-history:v1";
/** The user of a dashboard that names nobody: no sign-in, a local browser, a paired device. */
export const ANONYMOUS = "";

const MAX_RECORDS = 50;
const MAX_KEYS = 200;
const MAX_CHARS = 2000;

const VARIANTS = ["error", "warning", "success", "info"] as const;
export type RecordVariant = (typeof VARIANTS)[number];

export interface HistoryRecord {
  id: number;
  variant: RecordVariant;
  text: string;
  detail?: string;
  /** Epoch ms of the banner, or of its last changed text. */
  at: number;
  seen: boolean;
}

/** `entryId` / `key` link a record to its banner. Stack ids restart with the page, so they are never stored. */
interface OwnRecord extends HistoryRecord {
  entryId?: number;
  key?: string;
}

interface HistoryOwner {
  server: string;
  /** User id, or `ANONYMOUS`. */
  user: string;
}

/** Records (newest first) and the hashed keys already recorded (oldest first). */
interface Book {
  records: readonly OwnRecord[];
  keys: readonly string[];
}

interface HistorySnapshot {
  records: readonly HistoryRecord[];
  unseen: number;
  unseenError: boolean;
}

const EMPTY: Book = { records: [], keys: [] };

const isRecordVariant = (v: unknown): v is RecordVariant => (VARIANTS as readonly unknown[]).includes(v);

/** cyrb53: short and stable. It only has to tell keys apart, not to protect them. */
function hashKey(s: string): string {
  let a = 0xdeadbeef;
  let b = 0x41c6ce57;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    a = Math.imul(a ^ c, 2654435761);
    b = Math.imul(b ^ c, 1597334677);
  }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return (4294967296 * (2097151 & b) + (a >>> 0)).toString(36);
}

function parseRecord(raw: unknown, id: number): OwnRecord | null {
  if (typeof raw !== "object" || raw === null) return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.text !== "string" || !isRecordVariant(r.variant) || !Number.isFinite(r.at)) return null;
  return {
    id,
    variant: r.variant,
    text: r.text.slice(0, MAX_CHARS),
    ...(typeof r.detail === "string" ? { detail: r.detail.slice(0, MAX_CHARS) } : {}),
    at: r.at as number,
    seen: r.seen === true,
  };
}

function dropStored(): void {
  try {
    sessionStorage.removeItem(HISTORY_STORAGE_KEY);
  } catch {
    /* no storage: nothing to drop */
  }
}

class NotificationHistory {
  /** The last known owner and its records. Kept while the owner is being checked again. */
  private owner: HistoryOwner | null = null;
  private owned: Book = EMPTY;
  /** False until `bind`: new records go to `pending` and `owned` is not shown. */
  private bound = false;
  private pending: Book = EMPTY;
  private nextId = 1;
  private listeners = new Set<() => void>();
  private snapshot: HistorySnapshot = { records: [], unseen: 0, unseenError: false };

  subscribe = (cb: () => void): (() => void) => {
    this.listeners.add(cb);
    return () => {
      this.listeners.delete(cb);
    };
  };

  getSnapshot = (): HistorySnapshot => this.snapshot;

  /** Called by the stack for every push. `replaced` is the entry this push updates in place. */
  record(entryId: number, input: StackEntryInput, replaced?: StackEntryInput): void {
    const { variant } = input;
    if (input.record === false || !isRecordVariant(variant)) return;
    const book = this.current();
    const detail = input.detail ? { detail: input.detail.slice(0, MAX_CHARS) } : { detail: undefined };
    if (replaced && replaced.text === input.text && replaced.variant === variant) {
      // Same words again: the record keeps its place, time and seen state.
      if (replaced.detail !== input.detail) this.update({ ...book, records: book.records.map((r) => (r.entryId === entryId ? { ...r, ...detail } : r)) });
      return;
    }
    const key = input.recordKey === undefined ? undefined : hashKey(input.recordKey);
    if (key !== undefined && book.keys.includes(key)) return;
    const next: OwnRecord = {
      id: this.nextId++,
      variant,
      text: input.text.slice(0, MAX_CHARS),
      ...detail,
      at: Date.now(),
      seen: false,
      entryId,
      key,
    };
    this.update({
      records: [next, ...book.records.filter((r) => r.entryId !== entryId)],
      keys: key === undefined ? book.keys : [...book.keys, key],
    });
  }

  /** The server and user are known: join what waited with what this owner had. */
  bind(owner: HistoryOwner): void {
    const same = this.owner?.server === owner.server && this.owner.user === owner.user;
    if (this.bound && same) return;
    // While bound, `pending` is empty: records of another owner are dropped, never carried over.
    const waiting = this.bound ? EMPTY : this.pending;
    const earlier = same ? this.owned : this.load(owner);
    const updated = new Set(waiting.records.map((r) => r.entryId));
    this.owner = owner;
    this.bound = true;
    this.pending = EMPTY;
    this.update({
      records: [
        ...waiting.records.filter((r) => r.key === undefined || !earlier.keys.includes(r.key)),
        ...earlier.records.filter((r) => r.entryId === undefined || !updated.has(r.entryId)),
      ],
      keys: [...new Set([...earlier.keys, ...waiting.keys])],
    });
  }

  /** A new connection may be another user's: hide the records until `bind` answers who it is. */
  unbind(): void {
    if (!this.bound) return;
    this.bound = false;
    this.publish();
  }

  markSeen(): void {
    const book = this.current();
    if (book.records.every((r) => r.seen)) return;
    this.update({ ...book, records: book.records.map((r) => (r.seen ? r : { ...r, seen: true })) });
  }

  /** "Clear all": the known keys stay, so a replayed plugin toast does not come back. */
  clear(): void {
    this.update({ ...this.current(), records: [] });
  }

  /** Sign-out and server switch: forget everything at once. */
  reset(): void {
    this.owned = EMPTY;
    this.pending = EMPTY;
    dropStored();
    this.publish();
  }

  __resetForTests(opts: { keepStorage?: boolean } = {}): void {
    this.owner = null;
    this.bound = false;
    this.owned = EMPTY;
    this.pending = EMPTY;
    if (!opts.keepStorage) dropStored();
    this.publish();
  }

  private current(): Book {
    return this.bound ? this.owned : this.pending;
  }

  private update(book: Book): void {
    const capped: Book = { records: book.records.slice(0, MAX_RECORDS), keys: book.keys.slice(-MAX_KEYS) };
    if (this.bound) {
      this.owned = capped;
      this.save();
    } else this.pending = capped;
    this.publish();
  }

  private load(owner: HistoryOwner): Book {
    let raw: string | null = null;
    try {
      raw = sessionStorage.getItem(HISTORY_STORAGE_KEY);
      if (raw === null) return EMPTY;
      const data = JSON.parse(raw) as Record<string, unknown> | null;
      if (data?.server === owner.server && data.user === owner.user) {
        const records = Array.isArray(data.records) ? data.records : [];
        const keys = Array.isArray(data.keys) ? data.keys : [];
        return {
          records: records.map((r) => parseRecord(r, this.nextId++)).filter((r) => r !== null),
          keys: keys.filter((k): k is string => typeof k === "string"),
        };
      }
    } catch {
      /* unreadable: start empty */
    }
    dropStored();
    return EMPTY;
  }

  private save(): void {
    if (!this.owner) return;
    const records = this.owned.records.map(({ variant, text, detail, at, seen }) => ({ variant, text, detail, at, seen }));
    try {
      sessionStorage.setItem(HISTORY_STORAGE_KEY, JSON.stringify({ ...this.owner, records, keys: this.owned.keys }));
    } catch {
      // Full or blocked. An outdated copy could bring back cleared records, so keep none.
      dropStored();
    }
  }

  private publish(): void {
    const { records } = this.current();
    const fresh = this.bound ? records.filter((r) => !r.seen) : [];
    this.snapshot = { records, unseen: fresh.length, unseenError: fresh.some((r) => r.variant === "error") };
    for (const cb of this.listeners) {
      try {
        cb();
      } catch {
        /* ignore */
      }
    }
  }
}

export const notificationHistory = new NotificationHistory();

export function useNotificationHistory(): HistorySnapshot {
  return useSyncExternalStore(notificationHistory.subscribe, notificationHistory.getSnapshot, notificationHistory.getSnapshot);
}
