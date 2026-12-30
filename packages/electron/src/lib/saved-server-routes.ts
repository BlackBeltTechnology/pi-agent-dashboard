/**
 * The dashboard's own saved server list (`knownServers` in config.json), read by
 * the main process so an address the user added there is also tried when a paired
 * server is opened. Only entries with a pinned fingerprint are returned; the
 * caller still proves every address before using it.
 *
 * The file is user-editable: malformed entries and routes are dropped.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { defaultSchemeForPort } from "@blackbelt-technology/pi-dashboard-shared/server-routes.js";
import { type HostRef, isPlainHost, isValidPort } from "./server-discovery.js";

export interface SavedServer {
  fingerprint: string;
  refs: HostRef[];
}

const configFile = (): string => path.join(os.homedir(), ".pi", "dashboard", "config.json");

function toRef(raw: unknown): HostRef | null {
  const { host, port, scheme: given } = (raw ?? {}) as Record<string, unknown>;
  if (!isPlainHost(host) || !isValidPort(port)) return null;
  const scheme = given ?? defaultSchemeForPort(port);
  return scheme === "http" || scheme === "https" ? { scheme, host, port } : null;
}

/** Pinned saved servers with their usable routes; an absent or unreadable file yields none. */
export function readSavedServers(file: string = configFile()): SavedServer[] {
  try {
    const list: unknown = JSON.parse(fs.readFileSync(file, "utf8"))?.knownServers;
    if (!Array.isArray(list)) return [];
    return list.flatMap((entry: unknown): SavedServer[] => {
      const e = (entry ?? {}) as Record<string, unknown>;
      if (typeof e.fingerprint !== "string") return [];
      const refs = (Array.isArray(e.routes) ? e.routes : [e]).map(toRef).filter((r: HostRef | null): r is HostRef => r !== null);
      return refs.length > 0 ? [{ fingerprint: e.fingerprint, refs }] : [];
    });
  } catch {
    return [];
  }
}
