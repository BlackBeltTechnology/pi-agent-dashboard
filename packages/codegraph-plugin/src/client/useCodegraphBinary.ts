/**
 * `useCodegraphBinary()` — subscribe to the HOST-global binary store (one answer for the whole machine).
 * Used by the global settings section (ladder, Install, Re-probe) AND by the folder surfaces (one-line outcome,
 * blocker). See change: add-codegraph-code-plane (tasks 5.3, 6.5).
 */
import { useSyncExternalStore } from "react";
import { type BinarySnapshot, getBinaryStore } from "./codegraph-store.js";

export interface UseCodegraphBinaryResult extends BinarySnapshot {
  reprobe: () => Promise<void>;
  install: () => Promise<void>;
}

export function useCodegraphBinary(): UseCodegraphBinaryResult {
  const store = getBinaryStore();
  const snap = useSyncExternalStore(store.subscribe, store.getSnapshot, store.getSnapshot);
  return { ...snap, reprobe: store.reprobe, install: store.install };
}
