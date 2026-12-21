/**
 * roles-plugin bridge entry: pushes the global role map to the server as a
 * `roles_list` plugin message (`dashboard:plugin-message`) when the session is
 * ready. The role WS verbs (`role_set`, `role_preset_*`, `role_remove`,
 * `request_roles`) are deleted (role writes go over the plugin's REST routes),
 * so the entry registers no bridge inbound handler for them.
 * See change: decouple-roles-plugin-bridge-wiring, extract-roles-from-core (P7, D6).
 */
import { existsSync, mkdirSync, rmSync } from "node:fs";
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
  return { events, messages, emitted };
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

describe("roles bridge entry: role WS verbs deleted", () => {
  it("registers no inbound handler for any removed role verb", () => {
    setup();
    for (const type of ["role_set", "role_preset_load", "role_preset_save", "role_preset_delete", "role_remove", "request_roles"]) {
      expect(getBridgeInboundHandler(type), type).toBeUndefined();
    }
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
