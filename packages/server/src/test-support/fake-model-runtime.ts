/**
 * Minimal stateful pi `ModelRuntime` fake for `InternalRegistry` tests: built-in providers
 * from a table, merge-on-register, unregister deletes, no rejections (`getError()` empty).
 * See change: package-registered-provider-loading.
 */

export const fakeModel = (provider: string, id: string, baseUrl = `https://${provider}.example/v1`) => ({
  id,
  name: id,
  provider,
  api: "openai-completions",
  baseUrl,
  reasoning: false,
  input: ["text"],
  cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
  contextWindow: 1000,
  maxTokens: 100,
});

/** `builtins`: provider id → model ids pi ships for it. */
interface FakeProviderConfig {
  baseUrl?: string;
  models?: Array<{ id: string; baseUrl?: string } & Record<string, unknown>>;
  [key: string]: unknown;
}

export function fakeModelRuntime(builtins: Record<string, string[]>) {
  const ext = new Map<string, FakeProviderConfig>();
  const ids = () => [...new Set([...Object.keys(builtins), ...ext.keys()])];
  const modelsOf = (p: string): Array<Record<string, unknown>> => {
    const own = (ext.get(p)?.models ?? []).map((m) => ({
      ...fakeModel(p, m.id, m.baseUrl ?? ext.get(p)?.baseUrl),
      ...m,
      provider: p,
    }));
    return [...(builtins[p] ?? []).map((id) => fakeModel(p, id)), ...own];
  };
  return {
    ext,
    getProviders: () => ids().map((id) => ({ id })),
    getModels: (p?: string) => (p ? modelsOf(p) : ids().flatMap(modelsOf)),
    registerProvider: (id: string, config: FakeProviderConfig) => void ext.set(id, { ...(ext.get(id) ?? {}), ...config }),
    unregisterProvider: (id: string) => void ext.delete(id),
    getError: () => undefined,
    refresh: async () => {},
  };
}
