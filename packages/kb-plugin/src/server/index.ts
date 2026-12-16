/**
 * kb-plugin · SERVER entry.
 *
 * Mounts the `/api/kb/*` REST routes (stats / reindex / config) synchronously
 * (must register before `fastify.listen`). Reindex + config writes run here in
 * the dashboard-server process — no pi session required — so a session-less
 * worktree is both indexable and configurable (design §1b, §2).
 *
 * cwd validation consumes the host-provided `host.knownFolderCwds` service
 * (session cwds ∪ pinned dirs). Falls back to session cwds alone when the host
 * predates that seam. See change: add-kb-folder-slot.
 */

import type { ServerPluginContext } from "@blackbelt-technology/dashboard-plugin-runtime/server";
import { loadConfig } from "@blackbelt-technology/pi-dashboard-kb";
import {
  type Admission,
  type AdmitCwdOptions,
  admissionAllows,
  admitCwd,
  type IndeterminateInfo,
} from "@blackbelt-technology/pi-dashboard-shared/cwd-guard.js";
import { provideCoreHooks } from "./core-hooks.js";
import { KbJobRegistry } from "./job-registry.js";
import { applyConfigPatchAndTrust, mountKbRoutes, preflightWrite, reindexAll } from "./kb-routes.js";
import { outcomeOf } from "./reindex-runner.js";
import { createResolverTracker } from "./resolver-tracker.js";
import { mountStaleRoutes } from "./stale-routes.js";
import { createStaleSummaryService } from "./stale-summary.js";
import { readSubagentLimit } from "./subagent-limit.js";
import { defaultTriageRunner } from "./triage-runner.js";

const HOST_KNOWN_FOLDERS = "host.knownFolderCwds";
const HOST_CWD_ADMISSION_LOG = "host.cwdAdmissionOnIndeterminate";
const PLUGIN_ID = "kb";
const ROLES_BINDINGS = "roles.bindings";

/** Admit a `plugin_action` cwd (an absent one is a plain refusal). */
async function admitActionCwd(
  cwd: string | undefined,
  knownCwds: () => string[],
  options: AdmitCwdOptions,
): Promise<Admission> {
  return cwd ? admitCwd(cwd, knownCwds, options) : { kind: "refuse" };
}

async function registerPlugin(ctx: ServerPluginContext): Promise<void> {
  ctx.logger.info("kb-plugin server entry activated");
  const registry = new KbJobRegistry();

  const hostKnown = ctx.consume<() => string[]>(HOST_KNOWN_FOLDERS);
  const knownCwds = (): string[] => {
    if (hostKnown) return hostKnown();
    // Fallback: session cwds only (host lacks the pinned-dir seam). A
    // session-less worktree is unreachable in this mode — the host provide
    // is the supported path.
    return (ctx.sessionManager.listAll() as Array<{ cwd?: string }>)
      .map((s) => s.cwd)
      .filter((c): c is string => typeof c === "string" && c.length > 0);
  };

  // Undecidable admissions are logged through the host's throttled sink; the
  // access dialog is raised only from user-initiated write routes (never from
  // the WS `plugin_action` handler below). See change: harden-plugin-cwd-admission.
  const onIndeterminate = ctx.consume<(info: IndeterminateInfo) => void>(HOST_CWD_ADMISSION_LOG);
  const admitOptions = { onIndeterminate };

  // Stale-row resolver (change: redesign-kb-folder-page-and-stale-resolver): counts-only triage on a worker thread with an
  // in-memory summary, and single-flight tracking of the resolver session per folder. `onSettled` runs when the resolver's
  // run ends: its rows changed, so drop the summary and reindex (bash writes never trigger kb-extension's reindex).
  const triageRunner = defaultTriageRunner();
  const summary = createStaleSummaryService({ runner: triageRunner, logger: ctx.logger });
  const tracker = createResolverTracker({
    pluginId: PLUGIN_ID,
    sessionManager: ctx.sessionManager,
    onSessionResolved: ctx.onSessionResolved,
    onEvent: ctx.onEvent,
    onSessionEnded: ctx.onSessionEnded,
    sendToSession: ctx.sendToSession,
    logger: ctx.logger,
    onSettled: (cwd) => {
      summary.invalidate(cwd);
      startReindex(cwd, "kb resolver reindex skipped");
    },
  });
  ctx.fastify.addHook("onClose", async () => {
    await triageRunner.shutdown();
  });

  mountKbRoutes(ctx.fastify, { knownCwds, registry, holdCwdDenial: ctx.holdCwdDenial, admitOptions, logger: ctx.logger, staleSummary: summary, resolverTracker: tracker });
  mountStaleRoutes(ctx.fastify, {
    knownCwds,
    holdCwdDenial: ctx.holdCwdDenial,
    admitOptions,
    summary,
    tracker,
    spawnSession: ctx.spawnSession,
    // Looked up per request: the roles plugin provides the service during its own registration, in any load order.
    getRoles: () => ctx.consume<{ resolve(ref: string): { unresolved?: string; provider?: string; id?: string } }>(ROLES_BINDINGS),
    isPiExtensionInstalled: ctx.isPiExtensionInstalled,
    readSubagentLimit,
    logger: ctx.logger,
  });

  /** Start a background reindex unless one is running or a precondition refuses it
   *  (design D9: same preconditions as REST — refuse, log, create nothing). A job that is
   *  cancelling does not count as running: the request queues behind it (kb-plugin-index-jobs). */
  const startReindex = (cwd: string, refusalPrefix: string): void => {
    if (registry.willCoalesce(cwd)) return;
    const refused = preflightWrite(cwd, { needsSources: true });
    if (refused) {
      ctx.logger.warn(`${refusalPrefix} cwd=${cwd}: ${refused}`);
      return;
    }
    registry
      .start(cwd, (job) => reindexAll(cwd, ctx.logger, { signal: job.signal, onProgress: job.progress, onFolderGone: () => registry.cancel(cwd) }))
      .promise.catch((err) => {
        if (outcomeOf(err) === "cancelled") return; // the registry restored the pre-start state: not a failure
        ctx.logger.error(`kb reindex failed for ${cwd}: ${err instanceof Error ? err.message : String(err)}`);
      });
  };

  const handleConfigSet = (cwd: string, payload: Record<string, unknown>): void => {
    // Require a plain-object patch (arrays pass a bare typeof check; a
    // missing patch must NOT silently fall back to the control payload).
    if (!payload.patch || typeof payload.patch !== "object" || Array.isArray(payload.patch)) {
      ctx.logger.warn(`kb config.set rejected cwd=${cwd}: invalid patch (expected object)`);
      return;
    }
    const missing = preflightWrite(cwd, { needsSources: false });
    if (missing) {
      ctx.logger.warn(`kb config.set rejected cwd=${cwd}: ${missing}`);
      return;
    }
    const patch = payload.patch as Parameters<typeof applyConfigPatchAndTrust>[1];
    const result = applyConfigPatchAndTrust(cwd, patch);
    if (!result.ok) {
      ctx.logger.warn(`kb config.set rejected cwd=${cwd}: ${result.error}`);
      return;
    }
    if (result.untrustedRefs.length > 0) {
      ctx.logger.warn(`kb config.set could not trust cwd=${cwd}: ${result.untrustedRefs.join(", ")}`);
    }
    if (payload.reindex) startReindex(cwd, "kb config.set reindex skipped");
    const cfg = loadConfig(cwd);
    ctx.logger.info(`kb config.set applied cwd=${cwd} origin=${cfg.origin}`);
  };

  // plugin_action handler: reindex + config mutations reach the SAME cores the
  // REST routes call (no HTTP re-entry), guarded by the same cwd allow-list.
  // Fan-out routes this only for pluginId==="kb"; the guard is defense-in-depth.
  // See change: fix-plugin-action-fanout-and-handlers.
  const handlePluginAction = async (msg: unknown): Promise<void> => {
    const m = msg as { pluginId?: string; action?: string; payload?: Record<string, unknown> };
    if (m.pluginId !== PLUGIN_ID) return;
    const payload = m.payload ?? {};
    const cwd = typeof payload.cwd === "string" ? payload.cwd : undefined;
    // No response channel here, so an undecidable admission is logged and the
    // action dropped; a WS action never prompts. Admission precedes any IO.
    const admission = await admitActionCwd(cwd, knownCwds, admitOptions);
    if (!admissionAllows(admission, cwd)) {
      const why = admission.kind === "indeterminate" ? "cwd admission unavailable" : "cwd not allowed";
      ctx.logger.warn(`kb ${m.action ?? "(no action)"}: ${why} (${cwd ?? "missing"})`);
      return;
    }
    switch (m.action) {
      case "reindex":
        startReindex(cwd, "kb reindex refused");
        ctx.logger.info(`kb reindex requested cwd=${cwd} jobId=${registry.jobId(cwd) ?? "none"}`);
        break;
      case "config.set":
        handleConfigSet(cwd, payload);
        break;
      default:
        ctx.logger.warn(`unknown kb action: ${m.action}`);
    }
  };
  ctx.registerBrowserHandler("plugin_action", (msg) => {
    handlePluginAction(msg).catch((err) =>
      ctx.logger.error(`kb plugin_action failed: ${err instanceof Error ? err.message : String(err)}`),
    );
  });
  // Generic core hooks (setup-checklist config file, read-only trust listing). Published LAST: the loader never
  // removes service entries, so a registration that threw above must leave nothing behind.
  provideCoreHooks(ctx.provide);
}

export default registerPlugin;
