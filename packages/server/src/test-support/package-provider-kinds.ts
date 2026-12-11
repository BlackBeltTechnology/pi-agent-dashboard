/**
 * L1 harness for package provider kinds: the fake registrations (`fake-provider-registrations.ts`) load
 * through the fake pi extension loader (`fake-pi-extensions.ts`) and are applied by the real
 * `InternalRegistry` onto the REAL pi `ModelRuntime`, so readiness (`hasConfiguredAuth`), composed
 * logins and name / command rules are pi's own. Routes run on a Fastify app over that state.
 *
 * Credentials live in `$HOME/.pi/agent/auth.json` (tests run with a temp HOME).
 *
 * See change: package-provider-setup (D9).
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import Fastify, { type FastifyInstance } from "fastify";
import { tryReadAuthJson } from "../auth/provider-auth-storage.js";
import { createRealRuntime } from "../__tests__/helpers/pi-models-fixture.js";
import { InternalRegistry } from "../model-proxy/internal-registry.js";
import { type PackageProvidersRouteDeps, registerPackageProvidersRoutes } from "../routes/package-providers-routes.js";
import type { ServerModelRuntime } from "../model-proxy/server-model-runtime.js";
import { refreshPackageModels } from "../model-proxy/package-provider-loader.js";
import { type FakePiPackage, makeFakeLoader } from "./fake-pi-extensions.js";
import { KINDS, type KindId } from "./fake-provider-registrations.js";

export const KINDS_SOURCE = "npm:@test/pi-provider-kinds";

export const authPath = () => path.join(os.homedir(), ".pi", "agent", "auth.json");
export const readAuthFile = (): string => (fs.existsSync(authPath()) ? fs.readFileSync(authPath(), "utf-8") : "");
export function seedAuth(data: Record<string, unknown>): void {
  fs.mkdirSync(path.dirname(authPath()), { recursive: true });
  fs.writeFileSync(authPath(), `${JSON.stringify(data, null, 2)}\n`);
}
export function clearAuth(): void {
  fs.rmSync(authPath(), { force: true });
}

export interface KindsHarness {
  app: FastifyInstance;
  runtime: ServerModelRuntime & { refresh(opts: Record<string, unknown>): Promise<unknown> };
  registry: InternalRegistry;
  loader: ReturnType<typeof makeFakeLoader>["loader"];
  /** The fake package world: swap `packages[0].factory` to change what the next run registers. */
  world: { packages: FakePiPackage[] };
  /** Settle pi's availability snapshot (after a seed / credential write outside the routes). */
  settle(): Promise<void>;
  close(): Promise<void>;
}

/**
 * Load `kinds` from one package and apply them. `env` is the process env the server (and pi) read:
 * the caller sets / restores `process.env` itself; `extra` overrides route deps.
 */
export async function loadKinds(
  kinds: readonly KindId[],
  extra: Partial<PackageProvidersRouteDeps> = {},
  /** Register more routes on the app before it is ready (e.g. the provider-auth flow routes). */
  configure?: (app: FastifyInstance) => void,
): Promise<KindsHarness> {
  const world: { packages: FakePiPackage[] } = {
    packages: [
      {
        source: KINDS_SOURCE,
        path: "/pkgs/kinds/index.ts",
        factory: (api: Parameters<(typeof KINDS)["K1"]["register"]>[0]) => {
          for (const k of kinds) KINDS[k].register(api);
        },
      },
    ],
  };
  const runtime = (await createRealRuntime()) as KindsHarness["runtime"];
  let registry!: InternalRegistry;
  const { loader } = makeFakeLoader(world, {
    reconcile: async () => registry.reconcilePackages(),
    getApplyStates: () => registry.getPackageApplyStates(),
    refreshRuntime: (ids) => refreshPackageModels(runtime as never, ids),
  });
  registry = new InternalRegistry(runtime as never, {} as never, {
    readProviders: () => ({}),
    readModels: () => [],
    readAuth: () => (tryReadAuthJson() ?? {}) as Record<string, unknown>,
    env: process.env,
    packageProviders: loader,
  });
  await loader.requestRun({ trigger: "startup" });
  const settle = async () => {
    await runtime.refresh({ allowNetwork: false });
  };
  await settle();
  const app = Fastify();
  registerPackageProvidersRoutes(app, {
    loader,
    runtime: async () => runtime,
    sessionProviders: () => [],
    refreshProvider: async () => {},
    ...extra,
  });
  configure?.(app);
  await app.ready();
  return { app, runtime, registry, loader, world, settle, close: () => app.close() };
}
