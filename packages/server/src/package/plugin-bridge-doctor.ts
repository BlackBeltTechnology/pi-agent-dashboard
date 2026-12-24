/**
 * Doctor row "Plugin bridges": warns when a plugin bridge the dashboard registered
 * is absent from pi's `packages[]`, so pi sessions run without that plugin.
 * Read-only; Settings → Add-ons restores the entries.
 *
 * See change: warn-missing-plugin-bridges.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { DoctorCheck } from "@blackbelt-technology/pi-dashboard-shared/doctor-core.js";
import { findMissingPluginBridges } from "@blackbelt-technology/pi-dashboard-shared/plugin-bridge-register.js";

/** Parsed settings.json, or null when absent or unreadable. */
export function readPiSettings(settingsPath: string): unknown {
  try {
    return JSON.parse(fs.readFileSync(settingsPath, "utf-8"));
  } catch {
    return null;
  }
}

/** Null when settings.json cannot be read: there is nothing to judge. */
export function buildPluginBridgeDoctorCheck(
  settingsPath = path.join(os.homedir(), ".pi", "agent", "settings.json"),
): DoctorCheck | null {
  const settings = readPiSettings(settingsPath);
  if (settings === null) return null;
  const base = { name: "Plugin bridges", section: "pi-tooling" } as const;
  const missing = findMissingPluginBridges(settings);
  if (missing.length === 0) return { ...base, status: "ok", message: "All registered plugin bridges are visible to pi" };
  return {
    ...base,
    status: "warning",
    message: `${missing.length} plugin bridge(s) missing from pi's package list`,
    code: "doctor.plugin_bridges_missing",
    detail: missing.map((b) => `${b.pluginId}: ${b.path}`).join("\n"),
    suggestion: "Open **Settings → Add-ons → Needs attention** and choose **Restore**, then reload your sessions.",
  };
}
