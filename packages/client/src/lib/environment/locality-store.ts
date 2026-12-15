/**
 * Module store for the current server's `/api/health` locality read (read via `useSyncExternalStore`).
 * Holds ONE read, for the current origin only:
 * - an origin change resets it to pending and reads again (no reuse of an earlier answer);
 * - `noteConnected()` (App, on every WebSocket connect) re-reads, keeping the last answer meanwhile —
 *   except the first connect after a successful read of this origin (nothing new to learn);
 * - a failure sets `failed` (= unknown) and is never cached;
 * - one in-flight read at a time, shared by every consumer.
 * See change: add-client-environment-detection (design D7).
 */
import { parseClientLocality } from "@blackbelt-technology/pi-dashboard-shared/client-locality.js";
import type { HealthRead } from "./locality.js";

interface State {
  origin: string | null;
  read: HealthRead;
}

const PENDING: HealthRead = { kind: "pending" };

let state: State = { origin: null, read: PENDING };
let inFlight = false;
let seq = 0;
let connectedSinceOrigin = false;
const listeners = new Set<() => void>();

function set(next: State): void {
  state = next;
  for (const l of listeners) l();
}

async function fetchLocality(origin: string): Promise<HealthRead> {
  try {
    const res = await fetch(`${origin}/api/health`);
    if (!res.ok) return { kind: "failed" };
    return { kind: "ok", locality: parseClientLocality(await res.json()) };
  } catch {
    return { kind: "failed" };
  }
}

function startRead(origin: string): void {
  const mine = ++seq;
  inFlight = true;
  void fetchLocality(origin).then((read) => {
    if (mine !== seq) return; // superseded by an origin change or a newer read
    inFlight = false;
    if (state.origin === origin) set({ origin, read });
  });
}

/** Make `origin` the current server; reads it when it changed. */
export function ensureOrigin(origin: string): void {
  if (state.origin === origin) return;
  connectedSinceOrigin = false;
  set({ origin, read: PENDING });
  startRead(origin);
}

/** The dashboard WebSocket (re)connected: re-read the current server's locality. */
export function noteConnected(): void {
  const { origin, read } = state;
  if (origin === null || inFlight) return;
  const first = !connectedSinceOrigin;
  connectedSinceOrigin = true;
  if (first && read.kind === "ok") return;
  startRead(origin);
}

export function subscribeLocality(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function getLocalitySnapshot(): State {
  return state;
}

export function __resetLocalityStoreForTests(): void {
  state = { origin: null, read: PENDING };
  inFlight = false;
  seq++;
  connectedSinceOrigin = false;
  listeners.clear();
}
