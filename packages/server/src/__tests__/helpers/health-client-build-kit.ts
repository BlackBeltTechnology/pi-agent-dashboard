/**
 * Fixtures for the `/api/health.clientBuild` tests (`health-client-build.test.ts` + its budget sibling): a served
 * client directory, a declaration, a Fastify app with the system routes, and `cleanup()` for `afterEach`.
 * See change: add-served-build-coherence-and-hash-parity; migrate-budget-assertions.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  BUILD_DECLARATION_SCHEMA_VERSION,
  type BuildDeclaration,
  writeBuildDeclaration,
} from "@blackbelt-technology/dashboard-plugin-runtime/server";
import Fastify, { type FastifyInstance } from "fastify";
import { expect } from "vitest";
import { runtimePluginRegistryHash } from "../../lib/client-dist.js";
import { registerSystemRoutes } from "../../routes/system-routes.js";

const dirs: string[] = [];
const apps: FastifyInstance[] = [];

export async function cleanup(): Promise<void> {
  for (const app of apps.splice(0)) await app.close();
  for (const dir of dirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
}

/** A served-client fixture directory; `declaration: null` leaves it undescribed. */
export function makeBuild(declaration: BuildDeclaration | null): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "health-cb-"));
  dirs.push(dir);
  fs.writeFileSync(path.join(dir, "index.html"), "<!doctype html>", "utf-8");
  if (declaration) writeBuildDeclaration(dir, declaration);
  return dir;
}

export function declaration(overrides: Partial<BuildDeclaration> = {}): BuildDeclaration {
  return {
    schemaVersion: BUILD_DECLARATION_SCHEMA_VERSION,
    pluginRegistryHash: runtimePluginRegistryHash(true),
    fixturePolicy: "excluded",
    ...overrides,
  };
}

export async function makeApp(opts: { clientDir: string | null; dev?: boolean }): Promise<FastifyInstance> {
  const app = Fastify({ logger: false });
  apps.push(app);
  registerSystemRoutes(app, {
    sessionManager: { listActive: () => [], listAll: () => [] },
    preferencesStore: { flush: () => {} },
    metaPersistence: { flushAll: () => {} },
    config: { port: 8000, piPort: 9999, dev: opts.dev ?? false },
    networkGuard: async () => {},
    version: "test",
    clientDir: opts.clientDir,
  } as never);
  await app.ready();
  return app;
}

export async function getHealth(app: FastifyInstance): Promise<Record<string, unknown>> {
  const res = await app.inject({ method: "GET", url: "/api/health" });
  expect(res.statusCode).toBe(200);
  return JSON.parse(res.body) as Record<string, unknown>;
}

/** Median of a duration sample — robust to GC outliers under parallel load. */
export function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid];
}
