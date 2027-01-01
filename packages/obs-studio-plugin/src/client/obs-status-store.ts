/**
 * One client poller for every OBS surface (app-bar chip, chat group), started by
 * the first subscriber and stopped by the last (design D6). While the document is
 * visible:
 * - the instance list is read at most once per 60 s — the only request without a
 *   provisioned OBS or without operate authority;
 * - `live` is read per instance every 5 s (15 s while it does not run, 20 s after
 *   3 failures in a row), one request in flight.
 * Due times outlive a stop, so a remount or a tab flick never adds a request.
 *
 * A 403 for missing authority latches "observer" until the shell reconnects. The
 * poller never calls `status`: an observer must not re-arm the bridge idle timer.
 * See change: add-app-bar-status-slot.
 */
import { useShellConnectionStatus } from "@blackbelt-technology/dashboard-plugin-runtime";
import { useEffect, useSyncExternalStore } from "react";
import { API, ApiError, api, type Fetcher, type InstanceStatus } from "./api.js";

const LIST_MS = 60_000;
const LIVE_MS = 5_000;
const LIVE_NOT_RUNNING_MS = 15_000;
const LIVE_BACKOFF_MS = 20_000;
const ERRORS_BEFORE_BACKOFF = 3;

export interface ObsSnapshot {
  /** Provisioned instances in server order;empty before the first answer. */
  instances: InstanceStatus[];
  /** The caller lacks operate authority: managed state only, no controls. */
  observer: boolean;
  /** Instance picked in the chip popover (default: the first listed). */
  selectedId: string | undefined;
}

export type ObsAction = "scene" | "record" | "virtualcam";

export interface ObsStatusStore {
  subscribe(listener: () => void): () => void;
  getSnapshot(): ObsSnapshot;
  select(id: string): void;
  /** POST one control, then re-read at once. Resolves to an error code, or `null` on success. */
  act(id: string, action: ObsAction, body: Record<string, unknown>): Promise<string | null>;
  /** Report the shell connection status; a reconnect clears the observer latch. */
  connection(status: string): void;
}

interface Poll {
  /** Latest `live` body. */
  status?: InstanceStatus;
  errors: number;
  lastAt: number;
  timer?: ReturnType<typeof setTimeout>;
  inFlight: boolean;
  /** A mutation landed while a read was in flight: read again at once. */
  again: boolean;
}

/** OBS runs: `idle` only means that no lease is held. */
export const isRunning = (s: Pick<InstanceStatus, "state">): boolean => s.state === "healthy" || s.state === "idle";

const refusesOperate = (e: unknown): boolean =>
  e instanceof ApiError && e.status === 403 && (e.code === "insufficient_scope" || e.code === "operate_required");

const errorCode = (e: unknown): string => (e instanceof ApiError ? e.code : "unreachable");

export function createObsStatusStore({
  fetcher,
  doc = document,
}: {
  fetcher: Fetcher;
  doc?: Pick<Document, "visibilityState" | "addEventListener" | "removeEventListener">;
}): ObsStatusStore {
  const listeners = new Set<() => void>();
  const polls = new Map<string, Poll>();
  let listed: InstanceStatus[] = [];
  let listAt = Number.NEGATIVE_INFINITY;
  let listTimer: ReturnType<typeof setTimeout> | undefined;
  let observer = false;
  let selectedId: string | undefined;
  let connectionStatus: string | undefined;
  let snapshot: ObsSnapshot = { instances: [], observer: false, selectedId: undefined };

  const active = () => listeners.size > 0 && doc.visibilityState === "visible";

  const publish = () => {
    const ids = new Set(listed.map((i) => i.id));
    if (selectedId && !ids.has(selectedId)) selectedId = undefined;
    snapshot = {
      instances: listed.map((i) => (observer ? i : (polls.get(i.id)?.status ?? i))),
      observer,
      selectedId: selectedId ?? listed[0]?.id,
    };
    for (const l of listeners) l();
  };

  // ── instance list ──
  const scheduleList = () => {
    clearTimeout(listTimer);
    if (!active()) return;
    const wait = listAt + LIST_MS - Date.now();
    if (wait <= 0) void readList();
    else listTimer = setTimeout(readList, wait);
  };
  async function readList() {
    listAt = Date.now();
    scheduleList();
    try {
      listed = (await api<{ instances: InstanceStatus[] }>(fetcher, `${API}/instances`)).instances;
    } catch {
      return; // keep the last list; the next read is due in 60 s
    }
    for (const [id, p] of polls) {
      if (listed.some((i) => i.id === id)) continue;
      clearTimeout(p.timer);
      polls.delete(id);
    }
    publish();
    scheduleLive();
  }

  // ── live status per instance ──
  const pollOf = (id: string): Poll => {
    let p = polls.get(id);
    if (!p) {
      p = { errors: 0, lastAt: Number.NEGATIVE_INFINITY, inFlight: false, again: false };
      polls.set(id, p);
    }
    return p;
  };
  const interval = (p: Poll) => {
    if (p.errors >= ERRORS_BEFORE_BACKOFF) return LIVE_BACKOFF_MS;
    return p.status && !isRunning(p.status) ? LIVE_NOT_RUNNING_MS : LIVE_MS;
  };
  const scheduleOne = (id: string, now = false) => {
    const p = pollOf(id);
    clearTimeout(p.timer);
    if (p.inFlight) {
      p.again ||= now;
      return;
    }
    if (!active() || observer) return;
    const wait = now ? 0 : p.lastAt + interval(p) - Date.now();
    if (wait <= 0) void readLive(id);
    else p.timer = setTimeout(() => readLive(id), wait);
  };
  const scheduleLive = () => {
    for (const i of listed) scheduleOne(i.id);
  };
  const latchObserver = () => {
    observer = true;
    for (const p of polls.values()) {
      clearTimeout(p.timer);
      p.status = undefined;
    }
  };
  const failLive = (id: string, p: Poll, e: unknown) => {
    p.errors++;
    if (refusesOperate(e)) {
      latchObserver();
      return;
    }
    // One lost request must not blink the chip; a lasting failure must not show stale live data.
    const base = p.errors >= ERRORS_BEFORE_BACKOFF ? (p.status ?? listed.find((i) => i.id === id)) : undefined;
    if (base) p.status = { ...base, live: undefined, liveError: errorCode(e) };
  };
  async function readLive(id: string) {
    const p = pollOf(id);
    p.inFlight = true;
    p.lastAt = Date.now();
    try {
      p.status = await api<InstanceStatus>(fetcher, `${API}/${encodeURIComponent(id)}/live`);
      p.errors = p.status.liveError ? p.errors + 1 : 0;
    } catch (e) {
      failLive(id, p, e);
    }
    p.inFlight = false;
    const again = p.again;
    p.again = false;
    if (polls.get(id) !== p) return; // removed from the list meanwhile
    publish();
    scheduleOne(id, again);
  }

  const onVisibility = () => {
    scheduleList();
    for (const p of polls.values()) clearTimeout(p.timer);
    scheduleLive();
  };

  return {
    subscribe(listener) {
      listeners.add(listener);
      if (listeners.size === 1) {
        doc.addEventListener("visibilitychange", onVisibility);
        onVisibility();
      }
      return () => {
        listeners.delete(listener);
        if (listeners.size > 0) return;
        doc.removeEventListener("visibilitychange", onVisibility);
        clearTimeout(listTimer);
        for (const p of polls.values()) clearTimeout(p.timer);
      };
    },
    getSnapshot: () => snapshot,
    select(id) {
      selectedId = id;
      publish();
    },
    async act(id, action, body) {
      let failure: string | null = null;
      try {
        await api(fetcher, `${API}/${encodeURIComponent(id)}/${action}`, { method: "POST", body: JSON.stringify(body) });
      } catch (e) {
        failure = errorCode(e);
        if (refusesOperate(e)) {
          latchObserver();
          publish();
          return failure;
        }
      }
      scheduleOne(id, true);
      return failure;
    },
    connection(status) {
      const reconnected = status === "connected" && connectionStatus !== undefined && connectionStatus !== "connected";
      connectionStatus = status;
      if (!reconnected || !observer) return;
      observer = false;
      for (const p of polls.values()) {
        p.errors = 0;
        p.lastAt = Number.NEGATIVE_INFINITY;
      }
      publish();
      scheduleLive();
    },
  };
}

let shared: ObsStatusStore | undefined;
/** The page's one store, created on first use. */
export function obsStatusStore(): ObsStatusStore {
  shared ??= createObsStatusStore({ fetcher: (path, init) => fetch(path, init) });
  return shared;
}

/** Test-only: drop the shared store between cases. */
export function __resetObsStatusStoreForTests(): void {
  shared = undefined;
}

/** Live OBS state for a mounted surface; keeps the shared poller running. */
export function useObsStatus(): ObsSnapshot {
  const store = obsStatusStore();
  const connection = useShellConnectionStatus();
  useEffect(() => store.connection(connection), [store, connection]);
  return useSyncExternalStore(store.subscribe, store.getSnapshot, store.getSnapshot);
}
