/**
 * Folder home marker state for one cwd (`GET /api/folder-home`).
 *
 * `null` while the first read is in flight (the caller holds the pane blank instead of
 * flashing the centered prompt before a marker page appears); afterwards the settled
 * `FolderHomeData`. Never rejects: any failure settles as `{ state: "none" }` (fail open).
 * Module-cached per cwd for `CACHE_TTL_MS` with in-flight dedupe, so revisiting a folder
 * renders instantly. A malformed marker is logged once per (cwd, reason).
 *
 * See change: add-welcome-tutorial (directory-home-page spec).
 */
import type { FolderHomeData } from "@blackbelt-technology/pi-dashboard-shared/home-marker.js";
import { useEffect, useState } from "react";
import { fetchFolderHome } from "../lib/api/folder-home-api.js";

const CACHE_TTL_MS = 30_000;
const TIMEOUT_MS = 8_000;
const cache = new Map<string, { at: number; value: FolderHomeData }>();
const inflight = new Map<string, Promise<FolderHomeData>>();
const loggedInvalid = new Set<string>();

/** Test seam: drop the module cache and the invalid-marker log dedupe. */
export function resetFolderHomeCache(): void {
  cache.clear();
  inflight.clear();
  loggedInvalid.clear();
}

function load(cwd: string): Promise<FolderHomeData> {
  const hit = cache.get(cwd);
  if (hit && Date.now() - hit.at < CACHE_TTL_MS) return Promise.resolve(hit.value);
  const pending = inflight.get(cwd);
  if (pending) return pending;
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), TIMEOUT_MS);
  const p = fetchFolderHome(cwd, ctl.signal)
    .then((value) => {
      cache.set(cwd, { at: Date.now(), value });
      if (value.state === "invalid" && !loggedInvalid.has(`${cwd}\u0000${value.reason}`)) {
        loggedInvalid.add(`${cwd}\u0000${value.reason}`);
        console.warn(`[folder-home] invalid .pi/home.json in ${cwd}: ${value.reason}; showing the directory home`);
      }
      return value;
    })
    .finally(() => {
      clearTimeout(timer);
      inflight.delete(cwd);
    });
  inflight.set(cwd, p);
  return p;
}

/** Drop the cached result for `cwd` (the home frame calls it when its entry could not load). */
export function invalidateFolderHome(cwd: string): void {
  cache.delete(cwd);
}

export function useFolderHome(cwd: string): FolderHomeData | null {
  const [state, setState] = useState<{ cwd: string; value: FolderHomeData } | null>(() => {
    const hit = cache.get(cwd);
    return hit && Date.now() - hit.at < CACHE_TTL_MS ? { cwd, value: hit.value } : null;
  });

  useEffect(() => {
    let cancelled = false;
    void load(cwd).then((value) => {
      if (!cancelled) setState({ cwd, value });
    });
    return () => {
      cancelled = true;
    };
  }, [cwd]);

  // A result for a different cwd is never shown for this one.
  return state && state.cwd === cwd ? state.value : null;
}
