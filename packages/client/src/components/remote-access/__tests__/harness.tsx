/**
 * Shared harness for the Remote access page tests: a URL-routing fetch mock with a call log, a snapshot-source
 * builder, and `renderPage` (the real `SettingsPanel` opened on `/settings/remote-access`). Test-only.
 * Specs that use `renderPage` must also `vi.mock` `usePackageOperations` and `useAddonIssues` (see remote-access-page.test).
 */
import { render, screen } from "@testing-library/react";
import { vi } from "vitest";
import { SettingsPanel } from "../../settings/SettingsPanel.js";

export interface Sources {
  config?: Record<string, unknown>;
  status?: Record<string, unknown>;
  readiness?: Array<Record<string, unknown>>;
  endpoints?: Array<Record<string, unknown>>;
  /** Override a route: `"PUT /api/config"` → [status, body]. */
  routes?: Record<string, [number, unknown] | (() => [number, unknown])>;
}

interface Call {
  method: string;
  url: string;
  body?: unknown;
}

const jsonRes = (body: unknown, status = 200) =>
  ({
    ok: status < 400,
    status,
    headers: new Headers({ "content-type": "application/json" }),
    json: async () => body,
    text: async () => JSON.stringify(body),
    clone() {
      return this;
    },
  }) as unknown as Response;

export const reach = (resolved: string, pending = resolved, source = "config") => ({
  resolvedBindHost: resolved,
  pendingBindHost: pending,
  unreachable: [],
  bindHostSource: source,
});

/** The slice of `GET /api/config` the Settings shell itself needs, so the whole panel renders. */
const SHELL_BASE = {
  port: 8000, piPort: 9999, autoStart: true, autoShutdown: true, shutdownIdleSeconds: 300, spawnStrategy: "headless", dashboardName: "",
  bindHost: "127.0.0.1", devBuildOnReload: false, network: { trustMode: "pair", trustModeOrigin: "operator" },
  memoryLimits: { maxEventsPerSession: 200, maxStringFieldSize: 4000, maxWsBufferBytes: 4194304 },
};

export function baseConfig(over: Record<string, unknown> = {}) {
  return {
    ...SHELL_BASE,
    tunnel: { enabled: false, provider: "zrok", mode: "public", zrok: { persistent: true } },
    pairing: { acceptLanRequests: false },
    trustedNetworks: [],
    auth: { bypassHosts: [] },
    reachability: reach("127.0.0.1"),
    ...over,
  };
}

export function mockApi(src: Sources = {}) {
  const calls: Call[] = [];
  const state = {
    config: src.config ?? baseConfig(),
    status: src.status ?? { status: "inactive", serverOs: "darwin", connectedProviders: [], providers: [] },
  };
  vi.spyOn(globalThis, "fetch").mockImplementation((async (url: RequestInfo | URL, init?: RequestInit) => {
    const u = url.toString();
    const method = (init?.method ?? "GET").toUpperCase();
    let body: unknown;
    try {
      body = init?.body ? JSON.parse(String(init.body)) : undefined;
    } catch {
      body = init?.body;
    }
    calls.push({ method, url: u, body });
    const path = u.replace(/^https?:\/\/[^/]+/, "").split("?")[0];
    const override = src.routes?.[`${method} ${path}`];
    if (override) {
      const [status, b] = typeof override === "function" ? override() : override;
      return jsonRes(b, status);
    }
    if (path === "/api/config") return jsonRes(method === "PUT" ? { success: true } : { success: true, data: state.config });
    if (path === "/api/tunnel-status-detail") return jsonRes(state.status);
    if (path === "/api/tunnel-status") return jsonRes(state.status);
    if (path === "/api/tunnel-readiness") return jsonRes({ success: true, data: { providers: src.readiness ?? [{ provider: "zrok", state: "disconnected", endpoints: [] }] } });
    if (path === "/api/tunnel/endpoints") return jsonRes({ success: true, data: { endpoints: src.endpoints ?? [] } });
    if (path === "/api/tunnel/block-events") return jsonRes({ success: true, data: { events: [] } });
    if (path === "/api/plugins") return jsonRes({ success: true, plugins: [] });
    if (path === "/api/health") return jsonRes({ ok: true });
    if (path === "/api/network-interfaces") return jsonRes({ success: true, data: [] });
    if (path === "/api/paired-devices/revoked") return jsonRes({ success: true, data: [] });
    if (path === "/api/paired-devices") return jsonRes({ success: true, data: [] });
    if (path === "/api/known-servers") return jsonRes({ success: true, data: [], canManage: true });
    if (path === "/api/discover-servers") return jsonRes({ success: true, data: [] });
    return jsonRes({ success: true, data: {} });
  }) as typeof fetch);
  return { calls, state };
}

/** Open the real Settings shell on Remote access and wait for the page. */
export async function renderPage(path = "/settings/remote-access") {
  window.history.replaceState({}, "", path);
  const utils = render(<SettingsPanel />);
  await screen.findByTestId("remote-strip");
  return utils;
}

export const READY = (provider: string, state: string, endpoints: unknown[] = []) => ({ provider, state, endpoints });
