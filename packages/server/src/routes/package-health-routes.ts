/**
 * REST routes for `packages[]` health: classify entries and drop a
 * user-selected set. The server never decides what to remove — `drop` is an
 * explicit list of verbatim `packages[]` sources.
 *
 * Cleanup runs under the package-manager busy-lock (serialised with
 * install/remove), validates before touching disk (fail closed: any unknown
 * source → 400, no backup, no write), backs up the full file, rewrites
 * atomically, then drops cached package managers so a later install/remove
 * cannot write a stale `packages[]` back.
 *
 * See change: add-package-health-cleanup.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { formatJson, type LockedStep, type PiSettingsState, withPiSettingsLock } from "@blackbelt-technology/pi-dashboard-shared/pi-agent-settings-lock.js";
import { findMissingPluginBridges, restoreMissingPluginBridges } from "@blackbelt-technology/pi-dashboard-shared/plugin-bridge-register.js";
import type {
  PackageCleanupRequest,
  PackageCleanupResponse,
  PackageHealthListResponse,
  RestoreBridgesResponse,
} from "@blackbelt-technology/pi-dashboard-shared/rest-api.js";
import type { ApiResponse } from "@blackbelt-technology/pi-dashboard-shared/types.js";
import type { FastifyInstance } from "fastify";
import { holdRequestSignal } from "../access/hold-request.js";
import { scanPackageHealth } from "../package/package-health-scanner.js";
import type { PackageManagerWrapper } from "../package/package-manager-wrapper.js";
import { readPiSettings } from "../package/plugin-bridge-doctor.js";

/** Verbatim source of a `packages[]` entry (string, or object `.source`). */
function entrySource(entry: unknown): string | null {
  if (typeof entry === "string") return entry;
  if (entry && typeof entry === "object" && !Array.isArray(entry)) {
    const src = (entry as Record<string, unknown>).source;
    if (typeof src === "string") return src;
  }
  return null;
}

const errorMessage = (err: unknown): string => (err instanceof Error ? err.message : String(err));

class CleanupInputError extends Error {
  readonly unknown?: string[];

  constructor(
    message: string,
    unknown?: string[],
  ) {
    super(message);
    this.unknown = unknown;
  }
}

export function registerPackageHealthRoutes(
  fastify: FastifyInstance,
  deps: {
    packageManagerWrapper: Pick<PackageManagerWrapper, "listInstalled" | "runExclusive" | "invalidateAllPackageManagers">;
    /** Defaults to `~/.pi/agent/settings.json` (the file pi's global scope reads). */
    settingsPath?: string;
    now?: () => Date;
  },
) {
  const { packageManagerWrapper } = deps;
  const settingsPath = deps.settingsPath ?? path.join(os.homedir(), ".pi", "agent", "settings.json");
  const now = deps.now ?? (() => new Date());

  fastify.get("/api/packages/health", async () => {
    try {
      const rows = await packageManagerWrapper.listInstalled("global");
      const missingBridges = findMissingPluginBridges(readPiSettings(settingsPath));
      return { success: true, data: { ...scanPackageHealth(rows), missingBridges } } satisfies PackageHealthListResponse;
    } catch (err) {
      return { success: false, error: errorMessage(err) } satisfies ApiResponse;
    }
  });

  // See change: warn-missing-plugin-bridges.
  fastify.post("/api/packages/restore-bridges", async (request, reply) => {
    const hold = holdRequestSignal(request, reply);
    try {
      const data = await packageManagerWrapper.runExclusive(() => restoreBridges(settingsPath, now()), {
        label: "restore-bridges",
        signal: hold.signal,
      });
      if (data.restored.length > 0) packageManagerWrapper.invalidateAllPackageManagers();
      return { success: true, data } satisfies ApiResponse<RestoreBridgesResponse>;
    } catch (err) {
      reply.code(500);
      return { success: false, error: errorMessage(err) } satisfies ApiResponse;
    } finally {
      hold.release();
    }
  });

  fastify.post<{ Body: Partial<PackageCleanupRequest> | undefined }>("/api/packages/cleanup", async (request, reply) => {
    const drop = request.body?.drop;
    if (!Array.isArray(drop) || !drop.every((s) => typeof s === "string")) {
      reply.code(400);
      return { success: false, error: "drop must be an array of source strings" } satisfies ApiResponse;
    }
    const hold = holdRequestSignal(request, reply);
    try {
      const data = await packageManagerWrapper.runExclusive(async () => cleanupSettings(settingsPath, drop, now()), {
        label: "cleanup",
        signal: hold.signal,
      });
      if (data.dropped.length > 0) packageManagerWrapper.invalidateAllPackageManagers();
      return { success: true, data } satisfies ApiResponse<PackageCleanupResponse>;
    } catch (err) {
      if (err instanceof CleanupInputError) {
        reply.code(400);
        return { success: false, error: err.message, unknown: err.unknown };
      }
      reply.code(500);
      return { success: false, error: errorMessage(err) } satisfies ApiResponse;
    } finally {
      hold.release();
    }
  });
}

const refusal = (settingsPath: string, reason: string): Error => new Error(`Refusing to rewrite ${settingsPath}: ${reason}`);

/** ISO timestamp, ':' and '.' → '-' so the name is valid on Windows too. */
function backupSettings(settingsPath: string, ts: Date): string {
  const backupPath = `${settingsPath}.${ts.toISOString().replace(/[:.]/g, "-")}.bak`;
  fs.copyFileSync(settingsPath, backupPath, fs.constants.COPYFILE_EXCL);
  return backupPath;
}

/** One change under pi's settings lock; the writer keeps a symlinked file and its permissions. */
async function rewriteSettings<T>(settingsPath: string, step: (state: PiSettingsState) => LockedStep<T, Error>): Promise<T> {
  const res = await withPiSettingsLock<T, Error>(step, {}, { settingsPath });
  if (res.ok) return res.value;
  if (res.error === "fn") throw res.fail;
  throw new Error(res.error === "io" ? res.message : "settings.json is in use by another program. Try again.");
}

/** Put missing plugin bridges back. Nothing missing → no backup, no write. */
function restoreBridges(settingsPath: string, ts: Date): Promise<RestoreBridgesResponse> {
  return rewriteSettings<RestoreBridgesResponse>(settingsPath, (state) => {
    if (state.parseError) return { fail: refusal(settingsPath, state.parseError) };
    const { settings, restored } = restoreMissingPluginBridges(state.settings);
    if (restored.length === 0) return { value: { restored, backupPath: "" } };
    return { value: { restored, backupPath: backupSettings(settingsPath, ts) }, write: formatJson(settings) };
  });
}

/** A blank or absent file counts as empty; anything else must hold a JSON object. */
function cleanupSettings(settingsPath: string, drop: string[], ts: Date): Promise<PackageCleanupResponse> {
  return rewriteSettings<PackageCleanupResponse>(settingsPath, (state) => {
    if (state.parseError && state.raw.trim()) return { fail: refusal(settingsPath, state.parseError) };
    const packages = Array.isArray(state.settings.packages) ? state.settings.packages : [];
    const known = new Set(packages.map(entrySource).filter((s): s is string => s !== null));
    const dropSet = new Set(drop);
    const unknown = [...dropSet].filter((s) => !known.has(s));
    if (unknown.length > 0) return { fail: new CleanupInputError(`Unknown package sources: ${unknown.join(", ")}`, unknown) };

    if (dropSet.size === 0) return { value: { before: packages.length, after: packages.length, dropped: [], backupPath: "" } };

    const next = packages.filter((e) => {
      const src = entrySource(e);
      return src === null || !dropSet.has(src);
    });
    const backupPath = backupSettings(settingsPath, ts);
    return {
      value: { before: packages.length, after: next.length, dropped: [...dropSet], backupPath },
      write: formatJson({ ...state.settings, packages: next }),
    };
  });
}
