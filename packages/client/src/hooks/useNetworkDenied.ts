/**
 * Detects that the active server answers this browser with the network guard's
 * policy denial (HTTP 403 `network_not_allowed`) while the transport is down, so
 * the connection banner can show "Network not allowed" (with a Request access
 * action) instead of a generic "Disconnected / Retrying".
 *
 * Probes `GET {apiBase}/api/health` while the socket is `offline` or `auth_required`, then every
 * `intervalMs` until it connects; any other answer clears the denial. A transport
 * failure is NOT a denial. A 200 carrying `localProof: "required"` is the strict-default
 * "this tab needs proof" state. See changes: distinguish-offline-from-network-denied,
 * add-lan-knock-pairing (design D10), close-container-loopback-impersonation (D3),
 * surface-network-denial-on-health (a 200 `networkAccess` verdict is a denial too).
 */
import { LOCAL_PROOF_EXPIRED, LOCAL_PROOF_REQUIRED } from "@blackbelt-technology/pi-dashboard-shared/local-proof-signal.js";
import { NETWORK_NOT_ALLOWED } from "@blackbelt-technology/pi-dashboard-shared/network-denial-signal.js";
import { useEffect, useRef, useState } from "react";
import type { ConnectionStatus } from "./useWebSocket.js";

/** The command that authorizes a plain browser tab as local (printed by the server too). */
export const LOCAL_PROOF_COMMAND = "pi-dashboard open";

export interface NetworkDenied {
  hint?: string;
  /** `local_proof_required`: the strict default refuses this tab until `pi-dashboard open` authorizes it. */
  reason?: "local_proof_required";
  /** `local_proof_required` only: the browser WAS authorized and the authorization lapsed (distinct copy). */
  expired?: boolean;
  /** `local_proof_required` only: proof just arrived; the screen says "Unlocked. Opening setup…" for a moment, then clears. */
  unlocked?: boolean;
}

/** Re-probe cadence while the lockout screen shows, so it unlocks itself soon after `pi-dashboard open`. */
export const LOCKOUT_POLL_MS = 2_000;

export interface UseNetworkDeniedOptions {
  /** Re-probe cadence while offline. Default 10 s. */
  intervalMs?: number;
  /** Injectable for tests. */
  fetchImpl?: typeof fetch;
}

/** How long "Unlocked. Opening setup…" shows before the app loads. */
const UNLOCKED_MS = 900;

/** The probe could not reach the server at all (not an answer): a locked-out tab must stay locked. */
const UNREACHABLE = Symbol("unreachable");

async function probeNetworkDenied(apiBase: string, fetchImpl: typeof fetch): Promise<NetworkDenied | null | typeof UNREACHABLE> {
  try {
    const res = await fetchImpl(`${apiBase}/api/health`, { signal: AbortSignal.timeout(3000) });
    // Strict default: `/api/health` answers 200 to a bare-loopback tab but says it needs proof.
    if (res.status === 200) {
      const ok = (await res.json().catch(() => null)) as { localProof?: unknown; networkAccess?: { error?: unknown; hint?: unknown } | null } | null;
      if (ok?.localProof === LOCAL_PROOF_REQUIRED || ok?.localProof === LOCAL_PROOF_EXPIRED) {
        return { reason: "local_proof_required", ...(ok.localProof === LOCAL_PROOF_EXPIRED ? { expired: true } : {}), hint: `Run \`${LOCAL_PROOF_COMMAND}\` on this machine to authorize this browser.` };
      }
      // The server's verdict for THIS caller: its network guard would refuse the request.
      // See change: surface-network-denial-on-health (D6).
      const na = ok?.networkAccess;
      if (na && typeof na === "object" && na.error === NETWORK_NOT_ALLOWED) {
        return typeof na.hint === "string" ? { hint: na.hint } : {};
      }
      return null;
    }
    if (res.status !== 403) return null;
    const body = (await res.json().catch(() => null)) as { error?: unknown; hint?: unknown; reason?: unknown } | null;
    if (body?.error !== NETWORK_NOT_ALLOWED) return null;
    return {
      ...(typeof body.hint === "string" ? { hint: body.hint } : {}),
      ...(body.reason === "local_proof_required" ? { reason: "local_proof_required" as const } : {}),
    };
  } catch {
    return UNREACHABLE;
  }
}

export function useNetworkDenied(
  status: ConnectionStatus,
  apiBase: string,
  opts: UseNetworkDeniedOptions = {},
): NetworkDenied | null {
  const [denied, setDenied] = useState<NetworkDenied | null>(null);
  const deniedRef = useRef(denied);
  deniedRef.current = denied;
  const lockedOut = denied?.reason === "local_proof_required";
  const intervalMs = opts.intervalMs ?? (lockedOut ? LOCKOUT_POLL_MS : 10_000);
  const fetchImpl = opts.fetchImpl;

  useEffect(() => {
    if (status === "connected") {
      setDenied(null);
      return;
    }
    // `auth_required` too: with OAuth configured a refused socket becomes `auth_required`, and the
    // sign-in prompt is not what a tab that merely lacks proof is missing.
    if (status !== "offline" && status !== "auth_required") return;
    let cancelled = false;
    let unlockTimer: ReturnType<typeof setTimeout> | undefined;
    const doFetch = fetchImpl ?? globalThis.fetch.bind(globalThis);
    const run = () => {
      void probeNetworkDenied(apiBase, doFetch).then((d) => {
        if (cancelled) return;
        // A network error is not an answer: while locked out, keep the screen (and keep polling).
        if (d === UNREACHABLE) setDenied((prev) => (prev?.reason === "local_proof_required" ? prev : null));
        else if (d === null) {
          const cur = deniedRef.current;
          if (cur?.reason === "local_proof_required" && !cur.unlocked) {
            setDenied({ reason: "local_proof_required", unlocked: true });
            unlockTimer = setTimeout(() => setDenied(null), UNLOCKED_MS);
          } else if (!cur?.unlocked) setDenied(null);
        } else setDenied(d);
      });
    };
    run();
    const timer = setInterval(run, intervalMs);
    return () => {
      cancelled = true;
      clearInterval(timer);
      if (unlockTimer) clearTimeout(unlockTimer);
    };
  }, [status, apiBase, intervalMs, fetchImpl]);

  return denied;
}
