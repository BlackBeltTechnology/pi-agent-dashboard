/** ticket-boardui · SERVER entry: four read-only routes over a per-folder index. See change: add-ticket-boardui. */
import type { ServerPluginContext } from "@blackbelt-technology/dashboard-plugin-runtime/server";
import { type AdmitCwdOptions, admitCwd, releaseAdmission } from "@blackbelt-technology/pi-dashboard-shared/cwd-guard.js";
import { BoardIndex } from "./board-index.js";
import { createWorkerSource } from "./board-source.js";
import { DetailRunner } from "./detail-runner.js";
import { mountRoutes } from "./routes.js";

export default async function registerPlugin(ctx: ServerPluginContext): Promise<void> {
  const hostKnown = ctx.consume<() => string[]>("host.knownFolderCwds");
  const onIndeterminate = ctx.consume<NonNullable<AdmitCwdOptions["onIndeterminate"]>>("host.cwdAdmissionOnIndeterminate");
  const admitOptions: AdmitCwdOptions = onIndeterminate ? { onIndeterminate } : {};
  // Without the host's list nothing is known, so every folder is refused.
  const knownCwds = (): string[] => hostKnown?.() ?? [];

  const index = new BoardIndex({
    source: createWorkerSource(),
    admit: async (cwd) => {
      const admission = await admitCwd(cwd, knownCwds, admitOptions);
      if (admission.kind === "indeterminate") return undefined;
      if (admission.kind === "refuse") return false;
      // Work in the background asks again each time, so nothing is held.
      releaseAdmission(admission.token);
      return true;
    },
    broadcast: (message) => ctx.broadcastToSubscribers(message),
    log: ctx.logger,
  });
  const details = new DetailRunner({ log: ctx.logger });
  mountRoutes(ctx.fastify, { index, details, networkGuard: ctx.networkGuard, knownCwds, admitOptions });
  ctx.onShutdown(() => {
    index.close();
    details.close();
  });
}
