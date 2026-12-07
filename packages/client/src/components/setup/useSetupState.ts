/**
 * Live, derived setup state (nothing persisted, no new config key): the saved config, stored
 * credentials, the model catalogue and the folder facts App publishes. A provider counts as
 * connected only when its credential is stored AND its model list loads (re-tested on every load).
 * See change: redesign-settings-ux-and-onboarding (design A5, tasks 17.2-17.3).
 */
import type { ModelInfo } from "@blackbelt-technology/pi-dashboard-shared/types.js";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useModelCatalogue } from "../../hooks/useModelCatalogue.js";
import { PROVIDER_AUTH_EVENT } from "../../hooks/useProvidersReady.js";
import type { Config } from "../settings/settings-config.js";
import { fetchSetupConfig, fetchStoredProviders, putSetupConfig, type StoredProvider } from "./setup-api.js";
import { hasProjectFolder, useSetupEnv } from "./setup-env-store.js";
import { defaultModelResolves, type SetupDone } from "./setup-model.js";

export interface ConnectedProvider {
  id: string;
  name: string;
  /** Models the catalogue lists for it. */
  count: number;
}

/** A catalogue the caller already owns (the Settings panel): the probe reads it instead of fetching its own copy. */
export interface SharedCatalogue { models: ModelInfo[]; loading: boolean }

export function useSetupState(opts: { savedDefaultModel?: string | null; catalogue?: SharedCatalogue } = {}) {
  const [config, setConfig] = useState<Config | null>(null);
  const [stored, setStored] = useState<StoredProvider[] | null>(null);
  const shared = opts.catalogue;
  const own = useModelCatalogue({ seedFromCache: true, enabled: !shared });
  const catalogue = shared ?? own;
  const env = useSetupEnv();
  const { refetch: refetchOwn } = own;
  // A shared catalogue's owner refetches it on its own triggers (credential writes).
  const refetchCatalogue = useCallback(() => (shared ? Promise.resolve() : refetchOwn()), [shared, refetchOwn]);

  const reloadAll = useCallback(async () => {
    const [c, s] = await Promise.all([fetchSetupConfig(), fetchStoredProviders(), refetchCatalogue()]);
    if (c) setConfig(c);
    setStored(s);
  }, [refetchCatalogue]);

  // Initial read, then refetch on a credential write and on window focus (as `useProvidersReady`).
  useEffect(() => {
    let live = true;
    void Promise.all([fetchSetupConfig(), fetchStoredProviders()]).then(([c, s]) => {
      if (!live) return;
      if (c) setConfig(c);
      setStored(s);
    });
    const refresh = () => void reloadAll();
    window.addEventListener(PROVIDER_AUTH_EVENT, refresh);
    window.addEventListener("focus", refresh);
    return () => {
      live = false;
      window.removeEventListener(PROVIDER_AUTH_EVENT, refresh);
      window.removeEventListener("focus", refresh);
    };
  }, [reloadAll]);

  const models = catalogue.models;
  const connected = useMemo<ConnectedProvider[]>(() => {
    const out: ConnectedProvider[] = [];
    for (const p of stored ?? []) {
      const count = models.filter((m) => m.provider === p.id).length;
      if (count > 0) out.push({ id: p.id, name: p.name, count });
    }
    return out;
  }, [stored, models]);
  /** Stored credentials whose model list did not load: shown as "not tested" with a Test button. */
  const untested = useMemo(() => (stored ?? []).filter((p) => !connected.some((c) => c.id === p.id)), [stored, connected]);

  const defaultModel = opts.savedDefaultModel !== undefined ? opts.savedDefaultModel ?? undefined : config?.defaultModel;
  const done: SetupDone = {
    provider: connected.length > 0,
    model: defaultModelResolves(defaultModel, models),
    folder: hasProjectFolder(env),
  };
  const loading = stored === null || (config === null && opts.savedDefaultModel === undefined) || catalogue.loading;

  /** `PUT /api/config` with a partial, then mirror it locally (deep merge one level, as the Save bar writes). */
  const saveConfig = useCallback(async (partial: Record<string, unknown>): Promise<boolean> => {
    const ok = await putSetupConfig(partial);
    if (ok) {
      setConfig((prev) => {
        if (!prev) return prev;
        const next = { ...prev } as Record<string, unknown>;
        for (const [k, v] of Object.entries(partial)) {
          const cur = next[k];
          next[k] = v && typeof v === "object" && !Array.isArray(v) && cur && typeof cur === "object" ? { ...(cur as object), ...(v as object) } : v;
        }
        return next as unknown as Config;
      });
    }
    return ok;
  }, []);

  return { loading, config, stored: stored ?? [], connected, untested, models, done, defaultModel, env, saveConfig, reload: reloadAll, refetchCatalogue };
}

export type SetupState = ReturnType<typeof useSetupState>;
