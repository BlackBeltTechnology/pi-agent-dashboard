/**
 * Minimal fake pi module for `PackageProviderLoader` tests: a resolver over a
 * mutable package list and a `discoverAndLoadExtensions` that runs fixture
 * factories against a pi-shaped extension runtime (queues into `pending*`
 * until the loader rebinds the functions).
 *
 * See change: package-registered-provider-loading.
 */
import { PackageProviderLoader, type PackageProviderLoaderDeps } from "../model-proxy/package-provider-loader.js";

export interface FakePiApi {
  /** `(name, config)` registers a config; `(provider)` a complete native provider object (pi's overload). */
  registerProvider(name: string, config: Record<string, unknown>): void;
  registerProvider(provider: { id: string } & Record<string, unknown>): void;
  unregisterProvider(name: string): void;
}

export interface FakePiPackage {
  /** Package source, e.g. `npm:@acme/pi-provider`. */
  source: string;
  /** Extension entry path (unique per package). */
  path: string;
  enabled?: boolean;
  factory: (api: FakePiApi) => void | Promise<void>;
}

function makeFakePiExtensions(world: { packages: FakePiPackage[] }) {
  const discoverCalls: string[][] = [];
  const pi = {
    SettingsManager: { create: () => ({}) },
    DefaultPackageManager: class {
      async resolve() {
        return {
          extensions: world.packages.map((p) => ({
            path: p.path,
            enabled: p.enabled ?? true,
            metadata: { source: p.source, scope: "user", origin: "package" },
          })),
        };
      }
      listConfiguredPackages() {
        return [];
      }
    },
    async discoverAndLoadExtensions(paths: string[]) {
      discoverCalls.push(paths);
      const runtime = {
        pendingProviderRegistrations: [] as Array<{ name: string; config: unknown }>,
        pendingNativeProviderRegistrations: [] as Array<{ provider: { id: string } }>,
        registerProvider: (name: string, config: unknown) => {
          runtime.pendingProviderRegistrations.push({ name, config });
        },
        unregisterProvider: (name: string) => {
          runtime.pendingProviderRegistrations = runtime.pendingProviderRegistrations.filter((r) => r.name !== name);
          runtime.pendingNativeProviderRegistrations = runtime.pendingNativeProviderRegistrations.filter((r) => r.provider.id !== name);
        },
        registerNativeProvider: (provider: { id: string }) => {
          runtime.pendingNativeProviderRegistrations.push({ provider });
        },
        registerVirtualModel: () => {},
      };
      const errors: Array<{ path: string; error: string }> = [];
      for (const p of paths) {
        const pkg = world.packages.find((x) => x.path === p);
        const api: FakePiApi = {
          // Dispatch through `runtime` each call: the loader rebinds these for late registrations.
          registerProvider: ((n: string | { id: string }, c?: Record<string, unknown>) =>
            typeof n === "string" ? runtime.registerProvider(n, c) : runtime.registerNativeProvider(n)) as FakePiApi["registerProvider"],
          unregisterProvider: (n) => runtime.unregisterProvider(n),
        };
        try {
          await pkg?.factory(api);
        } catch (err) {
          errors.push({ path: p, error: err instanceof Error ? err.message : String(err) });
        }
      }
      return { errors, runtime };
    },
  };
  return { pi, discoverCalls };
}

/** A loader over the fake pi with no-op registry hooks; override any dep. */
export function makeFakeLoader(world: { packages: FakePiPackage[] }, deps: Partial<PackageProviderLoaderDeps> = {}) {
  const fake = makeFakePiExtensions(world);
  const loader = new PackageProviderLoader({
    loadPi: async () => fake.pi,
    agentDir: "/nonexistent-agent",
    neutralDir: `${process.env.HOME}/.pi/dashboard/package-providers`,
    listManagedOwnership: () => ({}),
    reconcile: async () => {},
    getApplyStates: () => [],
    ...deps,
  });
  return { loader, ...fake };
}
