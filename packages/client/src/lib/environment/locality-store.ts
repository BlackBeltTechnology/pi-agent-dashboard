/**
 * Module store for the current server's `/api/health` locality read (read via `useSyncExternalStore`).
 * Holds ONE read, for the current origin only:
 * - an origin change resets it to pending and reads again (no reuse of an earlier answer);
 * - `noteConnected()` (App, on every WebSocket connect) re-reads, keeping the last answer meanwhile;
 *   a newer read supersedes an in-flight one (its late answer is ignored);
 * - only a `200` counts; a present-but-malformed `clientLocality` is a failed read (only an ABSENT
 *   field means "older server"); a read that does not settle within `LOCALITY_READ_TIMEOUT_MS` fails;
 * - a failure sets `failed` (= unknown) and is never cached;
 * - consumers mounting together share the one read of their origin.
 * See change: add-client-environment-detection (design D7).
 */
import { parseClientLocality } from "@blackbelt-technology/pi-dashboard-shared/client-locality.js";
import type { HealthRead } from "./locality.js";

interface State {
  origin: string | null;
  read: HealthRead;
}

/** Deadline for one health read (fetch + body); a stalled read must not pin the last verdict. */
export const LOCALITY_READ_TIMEOUT_MS = 10_000;

const PENDING: HealthRead = { kind: "pending" };
const FAILED: HealthRead = { kind: "failed" };

let state: State = { origin: null, read: PENDING };
let seq = 0;
const listeners = new Set<() => void>();

function set(next: State): void {
  state = next;
  for (const l of listeners) l();
}

async function fetchLocality(origin: string): Promise<HealthRead> {
  try {
    const res = await fetch(`${origin}/api/health`);
    if (res.status !== 200) return FAILED;
    const body = (await res.json()) as unknown;
    const present = typeof body === "object" && body !== null && "clientLocality" in body;
    const locality = parseClientLocality(body);
    if (present && !locality) return FAILED;
    return { kind: "ok", locality };
  } catch {
    return FAILED;
  }
}

function withDeadline(read: Promise<HealthRead>): Promise<HealthRead> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<HealthRead>((resolve) => {
    timer = setTimeout(() => resolve(FAILED), LOCALITY_READ_TIMEOUT_MS);
  });
  return Promise.race([read, deadline]).finally(() => clearTimeout(timer));
}

function startRead(origin: string): void {
  const mine = ++seq;
  void withDeadline(fetchLocality(origin)).then((read) => {
    if (mine !== seq) return; // superseded by an origin change or a newer read
    if (state.origin === origin) set({ origin, read });
  });
}

/** Make `origin` the current server; reads it when it changed. */
export function ensureOrigin(origin: string): void {
  if (state.origin === origin) return;
  set({ origin, read: PENDING });
  startRead(origin);
}

/** The dashboard WebSocket (re)connected: re-read the current server's locality. */
export function noteConnected(): void {
  if (state.origin === null) return;
  startRead(state.origin);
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
  seq++;
  listeners.clear();
}
