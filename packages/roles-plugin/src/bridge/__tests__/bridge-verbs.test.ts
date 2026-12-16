/**
 * roles-plugin bridge entry: serves the dashboard's role verbs through the
 * generic bridge inbound registry and pushes the global role map to the server
 * as a `roles_list` plugin message (`dashboard:plugin-message`). Replaces the
 * role branches formerly hard-wired into the core bridge dispatch / lifecycle.
 * See change: decouple-roles-plugin-bridge-wiring.
 */
import { existsSync, mkdirSync, readFileSync, rmSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import {
  clearBridgeInboundHandlers,
  DASHBOARD_SESSION_READY_CHANNEL,
  dashboardNativeCommandSet,
  getBridgeInboundHandler,
} from "@blackbelt-technology/pi-dashboard-shared/dashboard-plugin/bridge-seams.js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import activate from "../index.js";

// Each file gets a private HOME for `os.homedir()`: the `roles:*` handler tests
// write the agent's role config under `~/.pi/agent/` and must not clobber (or be
// clobbered by) the parallel fs-watcher tests sharing the run's HOME. (Under the
// threads pool `process.env.HOME` does not reach `os.homedir()`, so mock it.)
vi.mock("node:os", async (importOriginal) => {
  const actual = await importOriginal<typeof import("node:os")>();
  const { mkdtempSync } = await import("node:fs");
  const { join } = await import("node:path");
  const home = mkdtempSync(join(actual.tmpdir(), "roles-bridge-home-"));
  return { ...actual, default: { ...actual, homedir: () => home }, homedir: () => home };
});

const CONFIG = () => join(homedir(), ".pi", "agent", "providers.json");

interface PluginMessage {
  pluginId: string;
  messageType: string;
  payload: { roles: Record<string, string>; presets: unknown[]; activePreset: string | null; builtinRoleNames: string[] };
}

/** A pi stub with a real event bus; captures `dashboard:plugin-message` emissions. */
function setup() {
  const handlers = new Map<string, Array<(d: any) => void>>();
  const messages: PluginMessage[] = [];
  const emitted: Array<[string, any]> = [];
  const events = {
    on: (channel: string, h: (d: any) => void) => {
      handlers.set(channel, [...(handlers.get(channel) ?? []), h]);
    },
    emit: (channel: string, data: any) => {
      emitted.push([channel, data]);
      if (channel === "dashboard:plugin-message") messages.push(data);
      for (const h of handlers.get(channel) ?? []) h(data);
    },
  };
  activate({ events });
  const inbound = (type: string, msg: Record<string, unknown> = {}) => {
    const handler = getBridgeInboundHandler(type);
    if (!handler) throw new Error(`no inbound handler for ${type}`);
    handler({ type, ...msg });
  };
  return { events, messages, emitted, inbound };
}

function resetConfig() {
  if (existsSync(CONFIG())) rmSync(CONFIG());
  mkdirSync(join(homedir(), ".pi", "agent"), { recursive: true });
}

beforeEach(() => {
  clearBridgeInboundHandlers();
  resetConfig();
});

afterEach(() => {
  clearBridgeInboundHandlers();
  dashboardNativeCommandSet().delete("roles");
  resetConfig();
});

describe("roles bridge entry: inbound verbs", () => {
  it("registers every role verb with the generic inbound registry", () => {
    setup();
    for (const type of ["role_set", "role_preset_load", "role_preset_save", "role_preset_delete", "role_remove", "request_roles"]) {
      expect(getBridgeInboundHandler(type), type).toBeTypeOf("function");
    }
  });

  it("role_set persists, then pushes one roles_list plugin message", () => {
    const t = setup();
    t.inbound("role_set", { role: "fast", modelId: "anthropic/haiku" });
    expect(JSON.parse(readFileSync(CONFIG(), "utf-8")).roles.fast).toBe("anthropic/haiku");
    expect(t.messages).toHaveLength(1);
    expect(t.messages[0]).toMatchObject({ pluginId: "roles", messageType: "roles_list" });
    expect(t.messages[0]?.payload.roles.fast).toBe("anthropic/haiku");
    expect(t.messages[0]?.payload.builtinRoleNames).toContain("fast");
  });

  it("a refused mutation pushes nothing", () => {
    const t = setup();
    t.inbound("role_set", { role: "bad name", modelId: "a/b" });
    t.inbound("role_preset_load", { presetName: "missing" });
    t.inbound("role_remove", { role: "coding" }); // built-ins are permanent
    expect(t.messages).toEqual([]);
  });

  it("role_set forwards preset; absent stays absent (settings-hotfix D3)", () => {
    const t = setup();
    t.inbound("role_set", { role: "fast", modelId: "a/b", preset: "Proxy" });
    t.inbound("role_set", { role: "fast", modelId: "a/b" });
    const sets = t.emitted.filter(([c]) => c === "roles:set").map(([, d]) => d);
    expect("preset" in sets[0]).toBe(true);
    expect("preset" in sets[1]).toBe(false);
  });

  it("role_preset_save forwards fromPreset; absent stays absent (settings-hotfix D3)", () => {
    const t = setup();
    t.inbound("role_preset_save", { presetName: "N", fromPreset: "Proxy" });
    t.inbound("role_preset_save", { presetName: "N" });
    const saves = t.emitted.filter(([c]) => c === "roles:preset-save").map(([, d]) => d);
    expect(saves[0]).toMatchObject({ name: "N", fromPreset: "Proxy" });
    expect("fromPreset" in saves[1]).toBe(false);
  });

  it("preset save → load → delete each push the updated map", () => {
    const t = setup();
    t.inbound("role_set", { role: "fast", modelId: "a/b" });
    t.inbound("role_preset_save", { presetName: "mine" });
    t.inbound("role_preset_load", { presetName: "mine" });
    t.inbound("role_preset_delete", { presetName: "mine" });
    expect(t.messages).toHaveLength(4);
    expect(t.messages[1]?.payload.presets).toEqual([{ name: "mine", roles: { fast: "a/b" } }]);
    expect(t.messages[2]?.payload.activePreset).toBe("mine");
    expect(t.messages[3]?.payload.activePreset).toBeNull();
  });

  it("request_roles pushes the current map even with no change", () => {
    const t = setup();
    t.inbound("request_roles");
    expect(t.messages).toHaveLength(1);
    expect(Object.keys(t.messages[0]?.payload.roles ?? {})).toContain("planning");
  });
});

describe("roles bridge entry: session ready + native command", () => {
  it("pushes the initial roles_list when the session is ready", () => {
    const t = setup();
    expect(t.messages).toEqual([]);
    t.events.emit(DASHBOARD_SESSION_READY_CHANNEL, { sessionId: "s1" });
    expect(t.messages).toHaveLength(1);
    expect(t.messages[0]).toMatchObject({ pluginId: "roles", messageType: "roles_list" });
  });

  it("marks /roles as dashboard-native (the Settings UI replaces it)", () => {
    expect(dashboardNativeCommandSet().has("roles")).toBe(false);
    setup();
    expect(dashboardNativeCommandSet().has("roles")).toBe(true);
  });
});
