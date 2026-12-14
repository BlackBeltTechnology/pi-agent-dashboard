/**
 * codegraph-plugin · SERVER entry.
 *
 * Mounts the `/api/codegraph/*` REST routes synchronously (must register before `fastify.listen`).
 * Everything that spawns the CodeGraph CLI goes through the shared `codegraph-driver` (one resolution
 * ladder, one per-cwd writer queue); this entry never spawns. cwd validation consumes the host-provided
 * `host.knownFolderCwds` service (session cwds ∪ pinned dirs), exactly like kb-plugin.
 *
 * See change: add-codegraph-code-plane (tasks 5.1, 5.2).
 */

import type { ServerPluginContext } from "@blackbelt-technology/dashboard-plugin-runtime/server";
import { createDriver, type Driver, type RecordEntry } from "@blackbelt-technology/pi-dashboard-codegraph-driver";
import type { AdmitCwdOptions, IndeterminateInfo } from "@blackbelt-technology/pi-dashboard-shared/cwd-guard.js";
import { mountCodegraphRoutes } from "./codegraph-routes.js";
import { CodegraphJobRegistry } from "./job-registry.js";

const HOST_KNOWN_FOLDERS = "host.knownFolderCwds";
const HOST_CWD_ADMISSION_LOG = "host.cwdAdmissionOnIndeterminate";

/** Wire the routes onto `ctx` with an explicit driver (the seam the route/entry tests inject a fake through). */
export function registerWithDriver(ctx: ServerPluginContext, driver: Driver): void {
  ctx.logger.info("codegraph-plugin server entry activated");
  const hostKnown = ctx.consume<() => string[]>(HOST_KNOWN_FOLDERS);
  const knownCwds = (): string[] => {
    if (hostKnown) return hostKnown();
    // Fallback: session cwds only (host lacks the pinned-dir seam).
    return (ctx.sessionManager.listAll() as Array<{ cwd?: string }>)
      .map((s) => s.cwd)
      .filter((c): c is string => typeof c === "string" && c.length > 0);
  };
  // Undecidable admissions are logged through the host's throttled sink (never prompted from here).
  const onIndeterminate = ctx.consume<(info: IndeterminateInfo) => void>(HOST_CWD_ADMISSION_LOG);
  const admitOptions: AdmitCwdOptions = { onIndeterminate };
  mountCodegraphRoutes(ctx.fastify, { driver, knownCwds, registry: new CodegraphJobRegistry(), admitOptions, logger: ctx.logger });
}

async function registerPlugin(ctx: ServerPluginContext): Promise<void> {
  // One log line per failed writer: cwd, operation, code, exit code and the stderr tail (the shared failure record carries the same entry).
  const onFailure = (e: RecordEntry): void =>
    ctx.logger.error(
      `[codegraph-plugin] ${e.op ?? "writer"} failed for ${e.cwd}: ${e.code ?? "error"}${e.exitCode != null ? ` (exit ${e.exitCode})` : ""}${e.stderr ? ` — ${e.stderr.trim().split("\n").slice(-3).join(" | ")}` : ""}`,
    );
  registerWithDriver(ctx, createDriver({ onFailure }));
}

export default registerPlugin;
