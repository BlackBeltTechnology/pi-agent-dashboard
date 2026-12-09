/**
 * Package-registered providers: `GET /api/package-providers`, refetched on every
 * `package_providers_changed` broadcast (window `pi-package-event`). Also owns the
 * "Refresh models" action: the POST answers 202, the outcome arrives in the next
 * broadcast, so a row stays "refreshing" until then.
 *
 * See change: package-registered-provider-loading (tasks 8.1, 8.3).
 */
import type { PackageProvidersResponse } from "@blackbelt-technology/pi-dashboard-shared/package-providers.js";
import { useCallback, useEffect, useRef, useState } from "react";
import { getApiBase } from "../lib/api/api-context.js";

export interface PackageProvidersApi {
  /** Null until the first read lands (or when it failed). */
  data: PackageProvidersResponse | null;
  /** Provider ids whose Refresh models is in flight. */
  refreshing: ReadonlySet<string>;
  refetch: () => Promise<void>;
  refreshModels: (id: string) => Promise<void>;
}

export function usePackageProviders(): PackageProvidersApi {
  const [data, setData] = useState<PackageProvidersResponse | null>(null);
  const [refreshing, setRefreshing] = useState<ReadonlySet<string>>(new Set());
  const mounted = useRef(true);
  const latest = useRef(0);

  const refetch = useCallback(async () => {
    const request = ++latest.current;
    try {
      const res = await fetch(`${getApiBase()}/api/package-providers`);
      if (!res.ok) return;
      const body = (await res.json()) as PackageProvidersResponse;
      if (mounted.current && request === latest.current && Array.isArray(body?.providers)) setData(body);
    } catch {
      // A failed read keeps the last list; the next broadcast retries.
    }
  }, []);

  useEffect(() => {
    mounted.current = true;
    void refetch();
    const onEvent = (e: Event) => {
      if ((e as CustomEvent).detail?.type !== "package_providers_changed") return;
      setRefreshing(new Set());
      void refetch();
    };
    window.addEventListener("pi-package-event", onEvent);
    return () => {
      mounted.current = false;
      window.removeEventListener("pi-package-event", onEvent);
    };
  }, [refetch]);

  const refreshModels = useCallback(async (id: string) => {
    setRefreshing((prev) => new Set(prev).add(id));
    try {
      const res = await fetch(`${getApiBase()}/api/package-providers/refresh`, { method: "POST" });
      if (res.ok) return;
    } catch {
      // fall through: the row leaves "refreshing"
    }
    setRefreshing((prev) => {
      const next = new Set(prev);
      next.delete(id);
      return next;
    });
  }, []);

  return { data, refreshing, refetch, refreshModels };
}
