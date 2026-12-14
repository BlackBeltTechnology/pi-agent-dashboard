/**
 * Dashboard port resolution, hand-written (no workspace import). Same
 * precedence as the dashboard's own resolver: `PI_DASHBOARD_PORT` /
 * `DASHBOARD_PORT` env > `~/.pi/dashboard/config.json` `port` > 8000.
 * `piPort` is resolved too (`PI_DASHBOARD_PI_PORT` / `PI_GATEWAY_PORT` > config
 * `piPort` > 9999) so the shape matches the original helper.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const DEFAULT_DASHBOARD_PORT = 8000;
const DEFAULT_GATEWAY_PORT = 9999;

export interface DashboardFileConfig {
  port?: number;
  piPort?: number;
  /** Server bind address (an IP literal or `localhost`); `trust --request` derives the dial host from it. */
  bindHost?: string;
}

/** `port` / `piPort` / `bindHost` from `~/.pi/dashboard/config.json`; `{}` when absent or unreadable. */
export function readDashboardFileConfig(home: string = os.homedir()): DashboardFileConfig {
  try {
    const raw = JSON.parse(fs.readFileSync(path.join(home, ".pi", "dashboard", "config.json"), "utf8")) as {
      port?: unknown;
      piPort?: unknown;
      bindHost?: unknown;
    };
    return {
      ...(typeof raw.port === "number" ? { port: raw.port } : {}),
      ...(typeof raw.piPort === "number" ? { piPort: raw.piPort } : {}),
      ...(typeof raw.bindHost === "string" && raw.bindHost.trim() ? { bindHost: raw.bindHost.trim() } : {}),
    };
  } catch {
    return {};
  }
}

export function resolveDashboardPorts(
  env: Record<string, string | undefined>,
  fileConfig?: DashboardFileConfig,
): { port: number; piPort: number } {
  const usable = (v: string | undefined): number | null => {
    if (!v) return null;
    const n = Number(v);
    return Number.isInteger(n) && n > 0 && n <= 65535 ? n : null;
  };
  const fromConfig = (v: number | undefined): number | null =>
    typeof v === "number" && Number.isInteger(v) && v > 0 && v <= 65535 ? v : null;
  const port = usable(env.PI_DASHBOARD_PORT) ?? usable(env.DASHBOARD_PORT) ?? fromConfig(fileConfig?.port) ?? DEFAULT_DASHBOARD_PORT;
  const piPort =
    usable(env.PI_DASHBOARD_PI_PORT) ?? usable(env.PI_GATEWAY_PORT) ?? fromConfig(fileConfig?.piPort) ?? DEFAULT_GATEWAY_PORT;
  return { port, piPort };
}
