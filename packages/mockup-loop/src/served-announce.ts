/**
 * `mockup:served` emitter: after a serve tool's server is ready, announce it to whatever host is listening so the host can
 * surface its own preview facility (R4). Neutral by design — no host, tool or product is named and nothing is imported from
 * a host. Same rules as the `mock-site:base-reservation` probe: the FIRST listener sets `probe.pending` synchronously, no
 * listener (or a throwing emit) means no wait, the wait is bounded by {@link SERVED_WAIT_MS}, a timeout / rejection /
 * malformed answer aborts `signal` and counts as unanswered. Erasable-only TypeScript (jiti gate).
 * See change: enable-remote-preview-origins-by-default (D5).
 */

/** How long the emitter waits for a host to answer `mockup:served`. Strictly above the bridge's own 1500 ms. */
export const SERVED_WAIT_MS = 2_000;
/** The neutral event name; no host-specific event name appears in this package. */
export const SERVED_EVENT = "mockup:served";

export interface ServedEvents {
  emit(channel: string, data: unknown): void;
}

export interface ServedInfo {
  kind: "mockup" | "mock-site";
  port: number;
  /** URL path the tool hands out (`/<token>/`, or the mock-site base, default `/`). */
  path: string;
  title?: string;
}

/** Resolves `true` only when a host answered exactly `{ shown: "canvas" }` within the bound; every other outcome is `false`. */
export async function announceServed(events: ServedEvents | undefined, info: ServedInfo): Promise<boolean> {
  if (!events) return false;
  const ac = new AbortController();
  const probe: ServedInfo & { pending?: Promise<unknown>; signal: AbortSignal } = { ...info, signal: ac.signal };
  try {
    events.emit(SERVED_EVENT, probe);
  } catch {
    return false;
  }
  if (probe.pending === undefined) return false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<"timeout">((r) => { timer = setTimeout(() => r("timeout"), SERVED_WAIT_MS); });
  try {
    const got = await Promise.race([Promise.resolve(probe.pending), timeout]);
    if (got === "timeout") { ac.abort(); return false; }
    if (got === null || got === undefined) return false;
    if ((got as { shown?: unknown }).shown === "canvas") return true;
    ac.abort(); // malformed: the host is told the tool gave up
    return false;
  } catch {
    ac.abort();
    return false;
  } finally {
    clearTimeout(timer);
  }
}
