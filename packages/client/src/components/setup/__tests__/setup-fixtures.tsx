/** Shared fetch stub + host for the setup-flow tests. See change: redesign-settings-ux-and-onboarding. */
import { vi } from "vitest";
import { publishSetupEnv, resetSetupEnv as resetEnvStore, type SetupEnv } from "../setup-env-store.js";
import { clearSetupMemory } from "../setup-memory.js";

interface Call { url: string; method: string; body?: any }

const headers = { get: (k: string) => (k.toLowerCase() === "content-type" ? "application/json" : null) };
export const ok = (data: unknown, status = 200) => Promise.resolve({ ok: true, status, headers, json: () => Promise.resolve(data) });
export const fail = (status: number, body: unknown = {}) => Promise.resolve({ ok: false, status, headers, json: () => Promise.resolve(body) });

export const SONNET = { provider: "anthropic", id: "claude-sonnet-5-5", name: "Claude Sonnet 5.5" };
export const anthropicModels = (n = 14) => Array.from({ length: n }, (_, i) => (i === 0 ? SONNET : { provider: "anthropic", id: `claude-m${i}`, name: `Claude M${i}` }));

export interface FakeServer {
  calls: Call[];
  config: Record<string, any>;
  status: Array<{ id: string; name: string; authenticated: boolean }>;
  models: Array<{ provider: string; id: string; name?: string }>;
  /** Models that appear (and the credential becomes stored) once this provider's key is written. */
  afterKey: Record<string, Array<{ provider: string; id: string; name?: string }>>;
  /** Reply of `POST /api/providers/test`. */
  testReply: (body: any) => Promise<any>;
  paired: Array<{ id: string; label: string; source: string }>;
  reachable: string[];
  tunnelActive: boolean;
  refreshModels?: () => void;
}

export function installServer(over: Partial<FakeServer> = {}): FakeServer {
  const s: FakeServer = {
    calls: [],
    config: { port: 8000, bindHost: "127.0.0.1", tunnel: { enabled: false }, network: { trustMode: "pair" }, defaultModel: "", auth: { providers: {} } },
    status: [],
    models: [],
    afterKey: { "anthropic-api": anthropicModels() },
    testReply: () => ok({ ok: true, status: 200, modelCount: 14, sample: [] }),
    paired: [],
    reachable: ["http://127.0.0.1:8000"],
    tunnelActive: false,
    ...over,
  };
  vi.stubGlobal("fetch", vi.fn((url: string, init?: any) => {
    const method = (init?.method ?? "GET").toUpperCase();
    const path = url.replace(/^https?:\/\/[^/]+/, "").split("?")[0];
    const body = init?.body ? JSON.parse(init.body) : undefined;
    s.calls.push({ url: path, method, body });
    if (path === "/api/config" && method === "GET") return ok({ success: true, data: structuredClone(s.config) });
    if (path === "/api/config" && method === "PUT") {
      for (const [k, v] of Object.entries(body)) {
        const cur = s.config[k];
        s.config[k] = v && typeof v === "object" && cur && typeof cur === "object" ? { ...cur, ...(v as object) } : v;
      }
      return ok({ success: true });
    }
    if (path === "/api/provider-auth/status") return ok(s.status);
    if (path === "/api/providers" && method === "GET") return ok({ success: true, providers: {}, health: {} });
    if (path === "/api/providers/test") return s.testReply(body);
    if (path.startsWith("/api/providers/") && path.endsWith("/refresh")) { s.refreshModels?.(); return ok({ success: true, health: null }); }
    if (path === "/api/provider-auth/api-key" && method === "PUT") {
      s.status.push({ id: body.provider, name: body.provider, authenticated: true });
      s.models.push(...(s.afterKey[body.provider] ?? []));
      return ok({ ok: true });
    }
    if (path === "/api/models") return ok({ success: true, data: s.models });
    if (path === "/api/tunnel-status") return ok(s.tunnelActive ? { status: "active", url: "https://robson-home.shares.zrok.io", serverOs: "linux" } : { status: "inactive", serverOs: "linux" });
    if (path === "/api/restart") return ok({ ok: true });
    if (path === "/api/pair/reachable-urls") return ok({ success: true, data: s.reachable });
    if (path === "/api/paired-devices") return ok({ success: true, data: s.paired });
    if (path.includes("/api/health")) return ok({ ok: true });
    return fail(404, null);
  }));
  return s;
}

export function setEnv(over: Partial<SetupEnv> = {}): SetupEnv & { pinFolder: ReturnType<typeof vi.fn>; startSession: ReturnType<typeof vi.fn> } {
  const env = { pinned: [], workspaceFolderCount: 0, pinFolder: vi.fn(), startSession: vi.fn(), ...over } as SetupEnv & { pinFolder: ReturnType<typeof vi.fn>; startSession: ReturnType<typeof vi.fn> };
  publishSetupEnv(env);
  return env;
}

/** Env store + the per-device setup memory (so a skip never leaks between tests). */
export function resetSetupEnv(): void {
  resetEnvStore();
  clearSetupMemory();
}
