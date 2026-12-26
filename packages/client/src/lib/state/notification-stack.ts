/**
 * Notification stack store — the ONE list behind every app banner (toasts, spawn errors, the
 * recovery offer, plugin `toast` decorators, the add-ons run banner). Producers `push`; the
 * `NotificationStackHost` renders the list floating, or docked into Settings while a dock
 * element is registered.
 *
 * - `durationMs: 0` is sticky; that is the only sticky rule.
 * - `push` with an existing `owner + key` replaces in place (same id, same position) and
 *   restarts the timer. Unkeyed pushes never dedupe.
 * - Dismiss (timer or ×) fades for 300 ms, then removes the entry and calls its `onDismiss`.
 *   `remove` / `removeOwner` withdraw silently (no `onDismiss`).
 *
 * Every push is also offered to the toast history (`notification-history.ts`), which decides what it keeps.
 *
 * Pattern: `subscribe` / `getSnapshot` for `useSyncExternalStore` (see `package-queue.ts`).
 *
 * See changes: addons-queue-strip-and-result-banners (D5, D6), centralize-notification-center (D1).
 */
import type { ToastVariant } from "../../components/primitives/Toast.js";
import { notificationHistory } from "./notification-history.js";

export const FADE_MS = 300;

interface StackAction {
  label: string;
  onClick: () => void;
  disabled?: boolean;
}

export interface StackEntryInput {
  owner: string;
  key?: string;
  variant: ToastVariant;
  text: string;
  /** Second line (floating) / " · detail" suffix (docked). */
  detail?: string;
  action?: StackAction;
  /** 0 = sticky. */
  durationMs: number;
  /** Called after × / timeout, once the fade ended. */
  onDismiss: () => void;
  /** Action press does not dismiss: the entry leaves when its server state changes. */
  keepOnAction?: boolean;
  /** Docked in Settings while the Add-ons strip is shown: render nothing (the strip is it). */
  skipWhenStrip?: boolean;
  /** `false`: a banner of live state (it returns while that state lasts), so it is never kept in Recent. */
  record?: boolean;
  /** Identity of a banner the server replays: a known key is not recorded again. */
  recordKey?: string;
}

export interface StackEntry extends StackEntryInput {
  id: number;
  /** Fading out (dismiss pressed or timer elapsed). */
  leaving: boolean;
}

interface StackState {
  entries: readonly StackEntry[];
  /** Element Settings registered for docked lines; `null` = banners float. */
  dock: HTMLElement | null;
  /** The Add-ons queue strip is mounted (it already shows the run). */
  stripShown: boolean;
}

class NotificationStack {
  private state: StackState = { entries: [], dock: null, stripShown: false };
  private listeners = new Set<() => void>();
  private expiry = new Map<number, ReturnType<typeof setTimeout>>();
  private fade = new Map<number, ReturnType<typeof setTimeout>>();
  private docks: HTMLElement[] = [];
  private nextId = 1;

  subscribe = (cb: () => void): (() => void) => {
    this.listeners.add(cb);
    return () => {
      this.listeners.delete(cb);
    };
  };

  getSnapshot = (): StackState => this.state;

  /** Add an entry, or replace the one with the same `owner + key` in place. Returns its id. */
  push(input: StackEntryInput): number {
    const idx = input.key !== undefined ? this.state.entries.findIndex((e) => e.owner === input.owner && e.key === input.key) : -1;
    if (idx >= 0) {
      const replaced = this.state.entries[idx];
      const id = replaced.id;
      this.clearTimers(id);
      const next = [...this.state.entries];
      next[idx] = { ...input, id, leaving: false };
      this.set({ entries: next });
      this.arm(id, input.durationMs);
      notificationHistory.record(id, input, replaced);
      return id;
    }
    const id = this.nextId++;
    this.set({ entries: [...this.state.entries, { ...input, id, leaving: false }] });
    this.arm(id, input.durationMs);
    notificationHistory.record(id, input);
    return id;
  }

  /** User ×, timer end: fade, then remove + `onDismiss`. */
  dismiss(id: number): void {
    const e = this.state.entries.find((x) => x.id === id);
    if (!e || e.leaving) return;
    this.clearTimers(id);
    this.set({ entries: this.state.entries.map((x) => (x.id === id ? { ...x, leaving: true } : x)) });
    this.fade.set(
      id,
      setTimeout(() => {
        this.fade.delete(id);
        const cur = this.state.entries.find((x) => x.id === id);
        if (!cur) return;
        this.set({ entries: this.state.entries.filter((x) => x.id !== id) });
        cur.onDismiss();
      }, FADE_MS),
    );
  }

  /** Action press: run it, then dismiss unless the entry keeps itself. */
  act(id: number): void {
    const e = this.state.entries.find((x) => x.id === id);
    if (!e?.action || e.action.disabled) return;
    e.action.onClick();
    if (!e.keepOnAction) this.dismiss(id);
  }

  /** Withdraw silently (no `onDismiss`). */
  remove(owner: string, key: string): void {
    const e = this.state.entries.find((x) => x.owner === owner && x.key === key);
    if (e) this.drop((x) => x.id === e.id);
  }

  removeById(id: number): void {
    this.drop((x) => x.id === id);
  }

  removeOwner(owner: string): void {
    this.drop((x) => x.owner === owner);
  }

  has(owner: string, key: string): boolean {
    return this.state.entries.some((e) => e.owner === owner && e.key === key);
  }

  /** Settings registers an element for docked lines. The newest registration wins. */
  registerDock(el: HTMLElement): () => void {
    this.docks.push(el);
    this.set({ dock: el });
    return () => {
      this.docks = this.docks.filter((d) => d !== el);
      this.set({ dock: this.docks[this.docks.length - 1] ?? null });
    };
  }

  setStripShown(shown: boolean): void {
    if (this.state.stripShown !== shown) this.set({ stripShown: shown });
  }

  __resetForTests(): void {
    for (const t of this.expiry.values()) clearTimeout(t);
    for (const t of this.fade.values()) clearTimeout(t);
    this.expiry.clear();
    this.fade.clear();
    this.docks = [];
    this.state = { entries: [], dock: null, stripShown: false };
    this.emit();
  }

  private drop(match: (e: StackEntry) => boolean): void {
    const gone = this.state.entries.filter(match);
    if (gone.length === 0) return;
    for (const e of gone) this.clearTimers(e.id);
    this.set({ entries: this.state.entries.filter((e) => !match(e)) });
  }

  private arm(id: number, durationMs: number): void {
    if (durationMs <= 0) return;
    this.expiry.set(
      id,
      setTimeout(() => {
        this.expiry.delete(id);
        this.dismiss(id);
      }, durationMs),
    );
  }

  private clearTimers(id: number): void {
    const a = this.expiry.get(id);
    if (a) clearTimeout(a);
    this.expiry.delete(id);
    const b = this.fade.get(id);
    if (b) clearTimeout(b);
    this.fade.delete(id);
  }

  private set(patch: Partial<StackState>): void {
    this.state = { ...this.state, ...patch };
    this.emit();
  }

  private emit(): void {
    for (const cb of this.listeners) {
      try {
        cb();
      } catch {
        /* ignore */
      }
    }
  }
}

export const notificationStack = new NotificationStack();
