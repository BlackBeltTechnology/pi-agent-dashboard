/**
 * sim-plugin · SERVER entry: mounts `/api/sim/*`, the observation job and the agent jobs.
 * cwd validation consumes `host.knownFolderCwds` (session cwds ∪ pinned
 * dirs), falling back to session cwds. See change: add-self-improvement-memory.
 */
import { homedir } from "node:os";
import type { ServerPluginContext } from "@blackbelt-technology/dashboard-plugin-runtime/server";
import type { IndeterminateInfo } from "@blackbelt-technology/pi-dashboard-shared/cwd-guard.js";
import { agentDir, loadGlobalConfig } from "@blackbelt-technology/pi-dashboard-sim-extension/core";
import { createAgentJobs } from "./agent-jobs.js";
import { SimObserver } from "./observer.js";
import { mountSimRoutes } from "./sim-routes.js";

export default async function registerPlugin(ctx: ServerPluginContext): Promise<void> {
  const agent = agentDir();
  const hostKnown = ctx.consume<() => string[]>("host.knownFolderCwds");
  const knownCwds = (): string[] =>
    hostKnown
      ? hostKnown()
      : (ctx.sessionManager.listAll() as Array<{ cwd?: string }>).map((s) => s.cwd).filter((c): c is string => typeof c === "string" && c.length > 0);
  const onIndeterminate = ctx.consume<(info: IndeterminateInfo) => void>("host.cwdAdmissionOnIndeterminate");
  const observer = new SimObserver({ agentDir: agent, windowN: () => loadGlobalConfig(agent).windowN, logger: ctx.logger });
  const jobs = createAgentJobs({ agentDir: agent, homeDir: homedir(), host: ctx, logger: ctx.logger });
  mountSimRoutes(ctx.fastify, { agentDir: agent, knownCwds, admitOptions: { onIndeterminate }, observer, jobs });
  observer.schedule(() => loadGlobalConfig(agent).autoObserve);
  ctx.fastify.addHook("onClose", async () => {
    jobs.close();
    await observer.shutdown();
  });
  ctx.logger.info("sim-plugin server entry activated");
}
