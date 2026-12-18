/**
 * REST routes for pi-resource ACTIVATION (enable/disable), distinct from
 * package install/uninstall (package-routes.ts).
 *
 *   POST /api/resources/toggle  — flip a resource's activation for a scope,
 *                                 delegating the write to pi's SettingsManager.
 *   POST /api/resources/trust   — persist the project-trust decision a toggle
 *                                 asked for, so the toggle can be retried.
 *   POST /api/resources/reload  — reload the sessions governed by a scope so
 *                                 pi re-reads its resource arrays.
 *
 * A project-scope toggle of an untrusted folder returns `403` with
 * `data.trustRequired` and the offered options rather than writing a file pi
 * would ignore.
 *
 * Granting project trust is the most consequential write here — it decides
 * whether every future pi session loads untrusted extensions from that folder —
 * so the trust endpoint is doubly bounded: the client may name only an option
 * *id* (the updates are re-derived server-side), and the folder must carry an
 * outstanding trust challenge raised by a real toggle. A client can therefore
 * neither choose the trust-store updates nor choose the path they apply to.
 * See change: project-scope-disable-global-resources.
 *
 * Concurrency: per-settings-file write mutex around the read-modify-write, so
 * two concurrent toggles of different resources can't clobber each other
 * (mirrors file-routes.ts). See change: folder-resource-activation-toggle.
 */

import type { ApiResponse } from "@blackbelt-technology/pi-dashboard-shared/types.js";
import type { FastifyInstance } from "fastify";
import { admitOptionalCwd, sendCwdFailure } from "../lib/file-cwd-admission.js";
import type { RouteAdmissionDeps } from "../lib/route-admission.js";
import type { PiGateway } from "../pi/pi-gateway.js";
import { AGENT_DIR } from "../pi/pi-resource-activation.js";
import {
  applyResourceToggle,
  settingsPathForScope,
  type ToggleScope,
  type ToggleType,
} from "../pi/resource-activation-toggle.js";
import { persistTrustDecision, trustOptionsFor } from "../pi/resource-toggle-trust.js";
import { withSettingsWriteLock } from "../pi/settings-write-lock.js";
import {
  __resetTrustChallenges,
  clearTrustChallenge,
  hasTrustChallenge,
  registerTrustChallenge,
} from "../pi/trust-challenges.js";
import type { SessionManager } from "../session/memory-session-manager.js";
import type { NetworkGuard } from "./route-deps.js";

// Outstanding trust challenges live in `pi/trust-challenges.ts`, shared with the
// Add-ons folder toggle. Re-exported so existing test imports keep working.
export { __resetTrustChallenges };

/** Session ids governed by a scope: local → folder prefix-match, global → all. */
/**
 * Does `cwd` govern `sessionCwd`? Same containment rule
 * `piGateway.findSessionsByCwd` applies, restated here because registry
 * entries are matched outside the gateway.
 */
function cwdGoverns(scopeCwd: string, sessionCwd: string): boolean {
  return (
    sessionCwd === scopeCwd ||
    sessionCwd.startsWith(`${scopeCwd}/`) ||
    scopeCwd.startsWith(`${sessionCwd}/`)
  );
}

function sessionsForScope(
  piGateway: PiGateway,
  sessionManager: SessionManager,
  scope: ToggleScope,
  cwd: string | undefined,
  registryEntries: ReadonlyArray<{ sessionId: string; cwd: string }>,
): string[] {
  // `findSessionsByCwd` / `getConnectedSessionIds` see OPEN sockets only, so a
  // headless session whose bridge died is invisible to both — while its pi is
  // alive and is precisely the process that must re-read the changed settings.
  // Union in the registry on BOTH scopes, applying the same cwd containment
  // rule for local. See change: fix-out-of-band-reload.
  const registryIds = new Set(registryEntries.map((e) => e.sessionId));
  const ids =
    scope === "local" && cwd
      ? [
          ...new Set([
            ...piGateway.findSessionsByCwd(cwd),
            ...registryEntries.filter((e) => cwdGoverns(cwd, e.cwd)).map((e) => e.sessionId),
          ]),
        ]
      : [...new Set([...piGateway.getConnectedSessionIds(), ...registryIds])];
  return ids.filter((sid) => {
    // A session the registry knows is alive stays a target even when the
    // session map has stamped it `ended` — that stamp fires on bridge-WS
    // close, which is exactly the case the respawn path rescues.
    if (registryIds.has(sid)) return true;
    const s = sessionManager.get(sid);
    return Boolean(s) && s?.status !== "ended";
  });
}

export function registerResourceActivationRoutes(
  fastify: FastifyInstance,
  deps: {
    networkGuard: NetworkGuard;
    piGateway: PiGateway;
    sessionManager: SessionManager;
    /**
     * The server's single reload entry point. Injected rather than a raw
     * `sendToSession` loop so `POST /api/resources/reload` resolves the same
     * keeper → respawn → bridge ladder as the reload button, and emits the
     * same one-terminal-feedback-per-reload contract.
     * Resolves `"error"` / `"refused"` instead of throwing.
     * See change: fix-out-of-band-reload.
     */
    dispatchReload: (sessionId: string) => Promise<string>;
    /** Sessions the headless PID registry knows are alive, with their cwd. */
    registrySessions: () => ReadonlyArray<{ sessionId: string; cwd: string }>;
    /**
     * Shared cwd admission (change: core-file-cwd-admission): a supplied toggle `cwd` must be
     * admitted; no `cwd` keeps the global scope. Absent → fail-closed (nothing is known).
     */
    routeAdmission?: RouteAdmissionDeps;
    /**
     * Request a global package provider load after a successful user-scope (`global`)
     * toggle; not awaited. See change: package-registered-provider-loading.
     */
    requestPackageLoad?: () => void;
  },
) {
  const { networkGuard, piGateway, sessionManager } = deps;
  const routeAdmission: RouteAdmissionDeps = deps.routeAdmission ?? {};

  // ── Toggle a resource's activation ──────────────────────────────
  fastify.post<{
    Body: {
      scope?: string;
      cwd?: string;
      type?: string;
      filePath?: string;
      enabled?: boolean;
      packageSource?: string;
    };
  }>("/api/resources/toggle", { preHandler: networkGuard }, async (request, reply) => {
    const body = request.body ?? {};
    const scope = body.scope === "local" ? "local" : body.scope === "global" ? "global" : null;
    if (!scope) {
      reply.code(400);
      return { success: false, error: "scope must be 'local' or 'global'" } satisfies ApiResponse;
    }

    // A supplied cwd is admitted for BOTH scopes before the settings path is computed, so every trust
    // challenge this route registers is for an admitted cwd. No cwd → the constant `undefined`.
    const admitted = await admitOptionalCwd(body.cwd, routeAdmission, reply);
    if (!admitted.ok) return sendCwdFailure(reply, admitted.failure);
    const cwd = admitted.cwd;

    const key = settingsPathForScope(scope, cwd);
    const result = await withSettingsWriteLock(key, () =>
      applyResourceToggle({
        scope,
        cwd,
        type: body.type as ToggleType,
        filePath: body.filePath as string,
        enabled: body.enabled as boolean,
        packageSource: body.packageSource,
      }),
    );

    if (!result.ok) {
      reply.code(result.status);
      if (result.trustRequired) {
        if (cwd) registerTrustChallenge(cwd);
        return {
          success: false,
          error: result.error,
          data: {
            trustRequired: true,
            trustOptions: result.trustOptions,
            implicitlyTrusted: result.implicitlyTrusted,
            ...(result.preselected ? { preselected: result.preselected } : {}),
            ...(result.dashboardSource ? { dashboardSource: result.dashboardSource } : {}),
          },
        } satisfies ApiResponse;
      }
      return { success: false, error: result.error } satisfies ApiResponse;
    }

    if (scope === "global") deps.requestPackageLoad?.();
    const affectedSessions = sessionsForScope(
      piGateway,
      sessionManager,
      scope,
      cwd,
      deps.registrySessions(),
    );
    return { success: true, data: { affectedSessions } } satisfies ApiResponse;
  });

  // ── Persist a project-trust decision for a folder ───────────────
  fastify.post<{ Body: { cwd?: string; optionId?: string } }>(
    "/api/resources/trust",
    { preHandler: networkGuard },
    async (request, reply) => {
      const { cwd, optionId } = request.body ?? {};
      if (!cwd || typeof cwd !== "string") {
        reply.code(400);
        return { success: false, error: "cwd is required" } satisfies ApiResponse;
      }
      if (!hasTrustChallenge(cwd)) {
        reply.code(409);
        return {
          success: false,
          error: "no outstanding trust decision for this folder",
        } satisfies ApiResponse;
      }
      // Re-derive the options here: the client may only name one, never supply
      // the trust-store updates itself.
      const option = trustOptionsFor(cwd).find((o) => o.id === optionId);
      if (!option) {
        reply.code(400);
        return { success: false, error: "unknown trust option" } satisfies ApiResponse;
      }
      try {
        if (option.updates.length > 0) {
          await persistTrustDecision(AGENT_DIR, option.updates);
        }
      } catch (err) {
        // The toggle stays unapplied: reporting success here would leave the
        // caller retrying a write pi will keep ignoring.
        reply.code(500);
        return {
          success: false,
          error: `failed to record the project trust decision: ${(err as Error)?.message ?? String(err)}`,
        } satisfies ApiResponse;
      }
      clearTrustChallenge(cwd);
      return { success: true, data: { trusted: option.trusted } } satisfies ApiResponse;
    },
  );

  // ── Reload the sessions governed by a scope ─────────────────────
  fastify.post<{ Body: { scope?: string; cwd?: string } }>(
    "/api/resources/reload",
    { preHandler: networkGuard },
    async (request, reply) => {
      const body = request.body ?? {};
      const scope = body.scope === "local" ? "local" : body.scope === "global" ? "global" : null;
      if (!scope) {
        reply.code(400);
        return { success: false, error: "scope must be 'local' or 'global'" } satisfies ApiResponse;
      }

      const ids = sessionsForScope(
        piGateway,
        sessionManager,
        scope,
        body.cwd,
        deps.registrySessions(),
      );
      let reloaded = 0;
      let deferred = 0;
      for (const sid of ids) {
        // `reloaded` counts only sessions a reload path actually took now
        // (`respawn` / `forwarded`); a busy session is `deferred` at enqueue
        // and reloaded once idle; `error` (no path, failed respawn) counts in
        // neither. See change: fix-reload-during-run.
        const outcome = await deps.dispatchReload(sid);
        if (outcome === "respawn" || outcome === "forwarded") reloaded++;
        else if (outcome === "deferred" || outcome === "merged") deferred++;
      }
      return { success: true, data: { reloaded, deferred } } satisfies ApiResponse;
    },
  );
}
