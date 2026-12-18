/**
 * npm `/latest` metadata for one package via `GET /api/packages/meta`.
 * `name` null (a git / local source) → `idle`, no request. 400 / 404 → `not-found`; any other
 * failure (502, network) → `failed`. The request is aborted on unmount / name change.
 * See change: addons-package-details-dialog (design D5).
 */
import type { PackageMetaResponse } from "@blackbelt-technology/pi-dashboard-shared/rest-api.js";
import { useEffect, useState } from "react";
import { getApiBase } from "../lib/api/api-context.js";
import type { MetaState } from "../lib/package/package-details.js";

export function usePackageMeta(name: string | null | undefined): { meta?: PackageMetaResponse; state: MetaState } {
  const [result, setResult] = useState<{ key: string; meta?: PackageMetaResponse; state: MetaState } | null>(null);

  useEffect(() => {
    if (!name) return;
    const ctrl = new AbortController();
    setResult({ key: name, state: "loading" });
    fetch(`${getApiBase()}/api/packages/meta?pkg=${encodeURIComponent(name)}`, { signal: ctrl.signal })
      .then(async (res) => {
        if (res.status === 400 || res.status === 404) return setResult({ key: name, state: "not-found" });
        const body = await res.json().catch(() => null);
        if (res.ok && body?.success) setResult({ key: name, meta: body.data, state: "ready" });
        else setResult({ key: name, state: "failed" });
      })
      .catch(() => {
        if (!ctrl.signal.aborted) setResult({ key: name, state: "failed" });
      });
    return () => ctrl.abort();
  }, [name]);

  if (!name) return { state: "idle" };
  if (!result || result.key !== name) return { state: "loading" };
  return { meta: result.meta, state: result.state };
}
