/**
 * The client's environment: hosting shell + where the current server (the API base) is.
 * `serverLocality` starts `unknown` — callers render their less-privileged variant for it.
 * A UX/behaviour hint only — NOT a trust boundary: never gate auth, credentials, pairing,
 * local proof or consent on it. See change: add-client-environment-detection (design D6, D7).
 */
import { useEffect, useMemo, useSyncExternalStore } from "react";
import { useApiBase } from "../api/api-context.js";
import { getOpenServerWindow } from "../electron-server-windows.js";
import { detectShell, type ShellInfo } from "./detect-shell.js";
import { type HealthRead, type LocalityVerdict, normaliseOrigin, resolveLocality } from "./locality.js";
import { ensureOrigin, getLocalitySnapshot, subscribeLocality } from "./locality-store.js";

export type ClientEnvironment = ShellInfo & LocalityVerdict;

const PENDING: HealthRead = { kind: "pending" };
const pageOrigin = () => (typeof window === "undefined" ? "" : window.location.origin);

export function useClientEnvironment(): ClientEnvironment {
  const apiBase = useApiBase();
  const page = pageOrigin();
  const origin = normaliseOrigin(apiBase, page);
  useEffect(() => {
    ensureOrigin(origin);
  }, [origin]);
  const snap = useSyncExternalStore(subscribeLocality, getLocalitySnapshot, getLocalitySnapshot);
  const read = snap.origin === origin ? snap.read : PENDING;
  const shell = useMemo(detectShell, []);
  return useMemo(
    () => ({
      ...shell,
      ...resolveLocality({ health: read, apiBase, pageOrigin: page, electronLocal: getOpenServerWindow() !== undefined }),
    }),
    [shell, read, apiBase, page],
  );
}
