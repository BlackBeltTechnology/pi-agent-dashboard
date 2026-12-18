/**
 * Live `status` snapshot for a FIRST-PARTY home frame. Reads existing client data
 * sources only (providers readiness, `/api/health`, `/api/tunnel-status`, paired
 * devices, login config, `/api/models`, the browser alias registry) and funnels everything
 * through `buildHomeStatus`, the allowlist that decides what may leave the parent.
 * Always active when called: mount it ONLY for a first-party frame (see `HomeFrame`'s
 * status pusher) so other folders cost no requests.
 *
 * Refreshes on mount and on window focus / the provider-auth event, so the tutorial
 * reacts after the user comes back from Settings.
 *
 * See change: add-welcome-tutorial (home-frame-bridge spec, task 2.4).
 */
import type { HomeStatusSnapshot } from "@blackbelt-technology/pi-dashboard-shared/home-bridge.js";
import { useEffect, useMemo, useState } from "react";
import { getApiBase } from "../lib/api/api-context.js";
import { useAliasList } from "@blackbelt-technology/dashboard-plugin-runtime/host";
import { buildHomeStatus, type HomeStatusSource, rolesFromAliases } from "../lib/home/home-status.js";
import { fetchLoginConfig } from "../lib/identity/login-config.js";
import { listPairedDevices } from "../lib/pairing/paired-devices-api.js";
import { PROVIDER_AUTH_EVENT, useProvidersReady } from "./useProvidersReady.js";

type Remote = Pick<HomeStatusSource, "plugins" | "trustPosture" | "tunnel" | "pairedDevices" | "authConfigured" | "models">;

async function getJson(path: string): Promise<unknown> {
  try {
    const res = await fetch(`${getApiBase()}${path}`);
    return res.ok ? await res.json() : null;
  } catch {
    return null;
  }
}

async function readRemote(): Promise<Remote> {
  const [health, tunnel, devices, login, models] = await Promise.all([
    getJson("/api/health") as Promise<{ plugins?: unknown; trustPosture?: unknown } | null>,
    getJson("/api/tunnel-status") as Promise<{ status?: unknown } | null>,
    listPairedDevices().catch(() => [] as unknown[]),
    fetchLoginConfig().catch(() => null),
    getJson("/api/models") as Promise<{ data?: unknown } | null>,
  ]);
  const status = tunnel?.status;
  // `TunnelStatus` is the zrok projection (shared/rest-api.ts): the provider is not on it,
  // so an active tunnel reports "zrok" and any other state reports "none".
  return {
    plugins: health?.plugins,
    trustPosture: health?.trustPosture ?? null,
    tunnel: { status, provider: status === "active" ? "zrok" : "none" },
    pairedDevices: devices,
    authConfigured: login?.active === true,
    models: models?.data,
  };
}

export interface HomeStatusInputs {
  /** Pinned directories on the dashboard. */
  pinnedCount: number;
  /** Sessions across the dashboard. */
  sessionCount: number;
}

/** `null` until the first read settles. */
export function useHomeStatus(inputs: HomeStatusInputs): HomeStatusSnapshot | null {
  const providers = useProvidersReady();
  // Alias refs come from the browser alias registry (live), not `GET /api/roles`.
  // See change: extract-roles-from-core (D10).
  const aliases = useAliasList();
  const [remote, setRemote] = useState<Remote | null>(null);

  useEffect(() => {
    let cancelled = false;
    const refresh = () => {
      void readRemote().then((r) => {
        if (!cancelled) setRemote(r);
      });
    };
    refresh();
    window.addEventListener("focus", refresh);
    window.addEventListener(PROVIDER_AUTH_EVENT, refresh);
    return () => {
      cancelled = true;
      window.removeEventListener("focus", refresh);
      window.removeEventListener(PROVIDER_AUTH_EVENT, refresh);
    };
  }, []);

  const rolesMap = useMemo(() => rolesFromAliases(aliases), [aliases]);

  return useMemo(
    () =>
      remote
        ? buildHomeStatus({
            ...remote,
            providersConnected: providers.count,
            pinnedCount: inputs.pinnedCount,
            sessionCount: inputs.sessionCount,
            roles: rolesMap,
          })
        : null,
    [remote, providers.count, inputs.pinnedCount, inputs.sessionCount, rolesMap],
  );
}
