/**
 * Per-browser "Show test fixtures" preference (System › Developer). Test fixture add-ons stay out
 * of the Add-on settings rail group, the Add-ons list and search unless this is on. `localStorage`
 * only (default off), never a config key. Best-effort: unavailable storage → off.
 * See change: redesign-settings-ux-and-onboarding (plugin-settings-consistency).
 */
import { useSyncExternalStore } from "react";

export const TEST_FIXTURES_KEY = "pi-dashboard:show-test-fixtures";
const listeners = new Set<() => void>();

function load(): boolean {
  try {
    return globalThis.localStorage?.getItem(TEST_FIXTURES_KEY) === "true";
  } catch {
    return false;
  }
}

function save(on: boolean): void {
  try {
    globalThis.localStorage?.setItem(TEST_FIXTURES_KEY, String(on));
  } catch {
    // not persisted
  }
  for (const notify of listeners) notify();
}

function subscribe(notify: () => void): () => void {
  listeners.add(notify);
  const onStorage = (e: StorageEvent) => {
    if (e.key === TEST_FIXTURES_KEY || e.key === null) notify();
  };
  globalThis.addEventListener?.("storage", onStorage);
  return () => {
    listeners.delete(notify);
    globalThis.removeEventListener?.("storage", onStorage);
  };
}

/** `[on, setOn]`, reactive across components and tabs. */
export function useShowTestFixtures(): [boolean, (on: boolean) => void] {
  return [useSyncExternalStore(subscribe, load, () => false), save];
}
