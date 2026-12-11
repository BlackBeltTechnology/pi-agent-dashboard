/**
 * React bindings over the active `HomeClient`: theme / language / status, and a blob-URL loader
 * for bridge assets. See change: add-welcome-tutorial (task 3.2).
 */
import type { HomeStatusSnapshot } from "@blackbelt-technology/pi-dashboard-shared/home-bridge.js";
import { useEffect, useState, useSyncExternalStore } from "react";
import { getHomeClient, type HomeState } from "./client";
import { applyThemeVars } from "./theme";

export function useHomeState(): HomeState {
  const client = getHomeClient();
  return useSyncExternalStore(client.subscribe, client.getState, client.getState);
}

export interface DashboardTheme {
  mode: "light" | "dark";
  name: string;
}

/**
 * Applies the received theme vars to `:root` (call it once, at the app root) and returns
 * `{mode, name}`. Before the first `theme` message: `dark` / `base`, the dashboard's default.
 */
export function useDashboardTheme(): DashboardTheme {
  const { theme } = useHomeState();
  useEffect(() => (theme ? applyThemeVars(theme) : undefined), [theme]);
  return { mode: theme?.mode ?? "dark", name: theme?.name ?? "base" };
}

/** Current language tag as pushed by the dashboard (initially the built language). */
export function useDashboardLang(): string {
  return useHomeState().lang;
}

/** Latest `status` snapshot, or `null` (not first-party / not delivered yet / mock without one). */
export function useDashboardStatus(): HomeStatusSnapshot | null {
  return useHomeState().status;
}

export type AssetUrl = { status: "loading" } | { status: "ready"; url: string } | { status: "missing" };

/**
 * Resolve the first available of `paths` through the bridge `asset` verb into a blob URL owned by
 * this frame (revoked on change/unmount). All paths missing → `missing`.
 */
export function useAssetUrl(paths: readonly string[]): AssetUrl {
  const key = paths.join("\u0000");
  const [result, setResult] = useState<{ key: string; value: AssetUrl }>({ key, value: { status: "loading" } });

  useEffect(() => {
    let cancelled = false;
    let created: string | null = null;
    const client = getHomeClient();
    void (async () => {
      for (const path of key === "" ? [] : key.split("\u0000")) {
        const r = await client.fetchAsset(path);
        if (cancelled) return;
        if (r.ok) {
          created = URL.createObjectURL(new Blob([r.buffer], { type: r.contentType }));
          setResult({ key, value: { status: "ready", url: created } });
          return;
        }
      }
      setResult({ key, value: { status: "missing" } });
    })();
    return () => {
      cancelled = true;
      if (created) URL.revokeObjectURL(created);
    };
  }, [key]);

  // A stale result (previous paths) is `loading` for the new ones.
  return result.key === key ? result.value : { status: "loading" };
}
