/**
 * Real-bus harness for the core `model:resolve` alias seam tests (change:
 * extract-roles-from-core, P2). Activates `provider-register.ts` on pi's REAL
 * `createEventBus` (synchronous emit) with a MUTABLE model registry, so one
 * test file can swap models / auth per case. Callers must `vi.mock("node:os",
 * … mockOsHomedir …)` + `useTmpHome()` first (activate reads providers.json).
 *
 * `beforeCore` lets a test attach listeners BEFORE the core handler (load-order
 * case). Module state of `provider-register.ts` (`modelRegistryRef`) is
 * shared across activations in one module graph; all activations use the same
 * mutable registry so that is harmless.
 */
import * as piAgent from "@earendil-works/pi-coding-agent";

export interface PiEventBus {
  emit(channel: string, data: unknown): void;
  on(channel: string, handler: (data: unknown) => unknown): () => void;
}
const { createEventBus } = piAgent as unknown as { createEventBus: () => PiEventBus };

export interface RegistryModel {
  provider: string;
  id: string;
  name?: string;
  reasoning?: boolean;
}

export interface MutableRegistry {
  models: RegistryModel[];
  auth: (m: RegistryModel) => Promise<unknown>;
  find(provider: string, id: string): RegistryModel | undefined;
  getAll(): RegistryModel[];
  getApiKeyAndHeaders(m: RegistryModel): Promise<unknown>;
}

export function mutableRegistry(models: RegistryModel[]): MutableRegistry {
  const reg: MutableRegistry = {
    models: models.map((m) => ({ ...m, name: m.name ?? m.id })),
    auth: async (m) => ({ ok: true, apiKey: `key-${m.provider}`, headers: {} }),
    find: (provider, id) => reg.models.find((m) => m.provider === provider && m.id === id),
    getAll: () => reg.models,
    getApiKeyAndHeaders: (m) => reg.auth(m),
  };
  return reg;
}

/** Create a real bus, run `beforeCore(bus)`, activate core, fire `session_start` with `registry`. */
export async function activateOnRealBus(
  registry: MutableRegistry,
  beforeCore?: (bus: PiEventBus) => void,
): Promise<PiEventBus> {
  const bus = createEventBus();
  beforeCore?.(bus);
  const lifecycle = new Map<string, Array<(e: unknown, c: unknown) => unknown>>();
  const pi = {
    events: bus,
    on: (name: string, fn: (e: unknown, c: unknown) => unknown) => lifecycle.set(name, [...(lifecycle.get(name) ?? []), fn]),
    registerProvider: () => {},
    unregisterProvider: () => {},
    setModel: async () => {},
  };
  const { activate } = await import("../../provider-register.js");
  activate(pi as never);
  for (const fn of lifecycle.get("session_start") ?? []) {
    await fn({}, { modelRegistry: registry, model: null, ui: { notify: () => {} } });
  }
  return bus;
}

/** JSON view of a probe; the Model object is reduced to provider/id (same as the 1.4 goldens). */
export function probeView(probe: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = { ...probe };
  const model = probe.model as { provider?: string; id?: string } | undefined;
  if (model) out.model = { provider: model.provider, id: model.id };
  return JSON.parse(JSON.stringify(out));
}

export const settle = () => new Promise((r) => setTimeout(r, 10));

/**
 * Provider-path modes (P3-P6): `fallback` = today's core (in-core `@` fallback
 * when no provider is present); `provider-only` = fallback disabled by the test
 * flag, as after P7. Every provider-path test runs in both.
 */
export const PROVIDER_MODES = ["fallback", "provider-only"] as const;
export type ProviderMode = (typeof PROVIDER_MODES)[number];

/** Switch core's alias fallback for the module graph (reset with `"fallback"`). */
export async function setProviderMode(mode: ProviderMode): Promise<void> {
  const { __setAliasProviderOnlyForTests } = await import("../../provider-register.js");
  __setAliasProviderOnlyForTests(mode === "provider-only");
}
