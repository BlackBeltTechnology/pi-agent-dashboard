/**
 * Real Fastify instance mounting the teams REST routes over a `TeamsEnv` (requests go through `inject`).
 * Shared by the blocking `perf-budgets.test.ts` and its budget copy `perf-budgets.budget.test.ts`.
 * Each test file registers `afterEach(closeRestApps)`.
 * See change: migrate-budget-assertions (B-teams-11).
 */
import Fastify, { type FastifyInstance } from "fastify";
import type { TeamsEnv } from "../../../__tests__/harness/index.js";
import { mountTeamsRoutes } from "../../routes.js";

const apps: FastifyInstance[] = [];

/** Close every app `restApp` created since the last call. */
export async function closeRestApps(): Promise<void> {
  await Promise.all(apps.splice(0).map((a) => a.close()));
}

export async function restApp(e: TeamsEnv): Promise<FastifyInstance> {
  const app = Fastify();
  apps.push(app);
  await mountTeamsRoutes(app, { store: e.rt.store, telemetry: e.rt.telemetry, ext: e.rt.ext, logger: e.fake.host.logger });
  await app.ready();
  return app;
}
