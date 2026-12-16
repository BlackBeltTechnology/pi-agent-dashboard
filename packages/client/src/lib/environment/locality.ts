/**
 * Where the server is relative to this device, from the evidence at hand (pure).
 * Order: the server's own `clientLocality` verdict > the Electron local origin (same-origin API base)
 * > the API base hostname being loopback — the last two ONLY when the server answered without the
 * field (an older server). A pending or failed read is `unknown`, never a hostname guess.
 * A UX hint only — NOT a trust boundary. See change: add-client-environment-detection (design D3, D6).
 */
import type { ClientLocality } from "@blackbelt-technology/pi-dashboard-shared/client-locality.js";

export type ServerLocality = "same-host" | "other-host" | "unknown";
type LocalityBasis = "server-peer" | "electron-owned" | "origin" | "none";

/** State of the `/api/health` read for the current server. `locality` undefined = field absent (older server). */
export type HealthRead = { kind: "pending" } | { kind: "failed" } | { kind: "ok"; locality: ClientLocality | undefined };

export interface LocalityVerdict {
  serverLocality: ServerLocality;
  localityBasis: LocalityBasis;
}

const UNKNOWN: LocalityVerdict = { serverLocality: "unknown", localityBasis: "none" };

/** `localhost`, `127.0.0.0/8`, `::1` (bracketed or not). */
function isLoopbackHostname(hostname: string): boolean {
  const h = hostname.toLowerCase().replace(/^\[|\]$/g, "");
  return h === "localhost" || h === "::1" || /^127\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(h);
}

/** The API base as an origin (`""` = the page origin). `URL` parsing, not a regex (no backtracking on long input). */
export function normaliseOrigin(apiBase: string, pageOrigin: string): string {
  if (apiBase === "") return pageOrigin;
  try {
    return new URL(apiBase).origin;
  } catch {
    return apiBase;
  }
}

export function resolveLocality(input: {
  health: HealthRead;
  apiBase: string;
  pageOrigin: string;
  /** The local-origin-gated Electron bridge is present (`getOpenServerWindow() !== undefined`). */
  electronLocal: boolean;
}): LocalityVerdict {
  const { health, apiBase, pageOrigin, electronLocal } = input;
  if (health.kind !== "ok") return UNKNOWN;
  if (health.locality) {
    return { serverLocality: health.locality.sameHost ? "same-host" : "other-host", localityBasis: "server-peer" };
  }
  const origin = normaliseOrigin(apiBase, pageOrigin);
  if (electronLocal && origin === pageOrigin) return { serverLocality: "same-host", localityBasis: "electron-owned" };
  let hostname = "";
  try {
    hostname = new URL(origin).hostname;
  } catch {
    return UNKNOWN;
  }
  return { serverLocality: isLoopbackHostname(hostname) ? "same-host" : "other-host", localityBasis: "origin" };
}
