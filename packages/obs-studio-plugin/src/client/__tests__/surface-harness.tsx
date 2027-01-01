/**
 * Mounts an OBS surface as the shell does (plugin context, popover primitive)
 * over stubbed `/api/plugins/obs-studio/*` answers. See change: add-app-bar-status-slot.
 */

import { CurrentPluginLayer, PluginContextProvider } from "@blackbelt-technology/dashboard-plugin-runtime/host";
import { withUiPrimitiveProvider } from "@blackbelt-technology/dashboard-plugin-runtime/test-support";
import { Popover } from "@blackbelt-technology/pi-dashboard-client-utils/Popover";
import { UI_PRIMITIVE_KEYS } from "@blackbelt-technology/pi-dashboard-shared/dashboard-plugin/ui-primitives.js";
import { render } from "@testing-library/react";
import type React from "react";
import { vi } from "vitest";
import type { InstanceStatus } from "../api.js";
import { __resetObsStatusStoreForTests } from "../obs-status-store.js";

export const BASE = "/api/plugins/obs-studio";

export const LIVE = { scenes: ["Webcam", "Desktop"], current: "Webcam", recording: false, virtualCam: false };
export const running = (id: string, live: Partial<typeof LIVE> = {}): InstanceStatus => ({ id, mode: "attached", state: "healthy", live: { ...LIVE, ...live } });
export const inState = (id: string, state: string, over: Partial<InstanceStatus> = {}): InstanceStatus => ({ id, mode: "attached", state, ...over });

/** Mutable server: `instances` in order; `observer` refuses every operate route. */
export interface FakeObsApi {
  instances: InstanceStatus[];
  observer: boolean;
  calls: string[];
  posts: Array<{ path: string; body: unknown }>;
}

export function stubObsApi(instances: InstanceStatus[], observer = false): FakeObsApi {
  const api: FakeObsApi = { instances, observer, calls: [], posts: [] };
  __resetObsStatusStoreForTests();
  const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
  vi.stubGlobal("fetch", async (path: string, init?: RequestInit) => {
    api.calls.push(`${init?.method ?? "GET"} ${path}`);
    if (path === `${BASE}/instances`) return json({ instances: api.instances.map(({ live: _l, liveError: _e, ...managed }) => managed) });
    if (api.observer) return json({ error: "operate_required" }, 403);
    const [id, op] = path.slice(BASE.length + 1).split("/");
    if (op === "live") return json(api.instances.find((i) => i.id === id) ?? { error: "not-found" });
    api.posts.push({ path: path.slice(BASE.length + 1), body: JSON.parse(String(init?.body)) });
    return json({ ok: true, result: {} });
  });
  return api;
}

export function renderSurface(ui: React.ReactElement) {
  return render(
    withUiPrimitiveProvider(
      { [UI_PRIMITIVE_KEYS.popover]: Popover },
      <PluginContextProvider connectionStatus="connected">
        <CurrentPluginLayer pluginId="obs-studio">{ui}</CurrentPluginLayer>
      </PluginContextProvider>,
    ),
  );
}
