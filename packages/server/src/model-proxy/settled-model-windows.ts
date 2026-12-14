/**
 * The settled model registry's per-model context windows, as a dependency-free store.
 *
 * `registry-singleton.ts` writes it when the registry settles (blocks + custom discovery done);
 * session code reads it WITHOUT importing the registry (and its heavy graph). `null` until the
 * first settle and after a dispose, so no partial registry view is ever consulted.
 *
 * See change: authoritative-context-window (design D4).
 */

/** One model's window as the settled registry reports it. `defaulted` = synthesized, not a fact. */
export interface SettledModelWindow {
  contextWindow: number;
  defaulted: boolean;
}

let snapshot: ReadonlyMap<string, SettledModelWindow> | null = null;

/** `provider/id` → window of the last settled registry; `null` until the first settle (or after dispose). */
export function getSettledModelWindows(): ReadonlyMap<string, SettledModelWindow> | null {
  return snapshot;
}

/** Registry-singleton only: publish (or clear with `null`) the settled snapshot. */
export function setSettledModelWindows(next: ReadonlyMap<string, SettledModelWindow> | null): void {
  snapshot = next;
}
