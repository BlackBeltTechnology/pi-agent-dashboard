/**
 * Plugin-registered WS frame scope/tier (change: decouple-browser-plugin-protocol).
 * Core carries no plugin frame literals; a plugin declares them at load.
 */
import { wsMessageTier } from "@blackbelt-technology/pi-dashboard-shared/ws-message-tiers.js";
import { afterEach, describe, expect, it } from "vitest";
import {
  classifyBrowserMessage,
  isSessionOwnedMessage,
  registerPluginWsMessageScope,
  unregisterPluginWsMessageScope,
} from "../ws-message-scope.js";
import { classifyWsRoad } from "../ws-road-classification.js";

const PLUGIN = "test-plugin";

afterEach(() => {
  unregisterPluginWsMessageScope(PLUGIN);
  unregisterPluginWsMessageScope("other-plugin");
});

describe("registerPluginWsMessageScope", () => {
  it("unregistered frame types fail closed: unclassified scope, operate tier, no road", () => {
    expect(classifyBrowserMessage("tp_frame")).toBeUndefined();
    expect(isSessionOwnedMessage("tp_frame")).toBe(false);
    expect(wsMessageTier("tp_frame")).toBe("operate");
    expect(classifyWsRoad({ type: "tp_frame" })).toBeUndefined();
  });

  it("registered frames classify by their declared scope, tier and road access", () => {
    registerPluginWsMessageScope(PLUGIN, [
      { type: "tp_write", scope: "non-session", tier: "operate" },
      { type: "tp_read", scope: "non-session", tier: "observe", access: "read" },
      { type: "tp_owned", scope: "session", tier: "control" },
    ]);
    expect(classifyBrowserMessage("tp_write")).toBe("non-session");
    expect(classifyBrowserMessage("tp_owned")).toBe("session");
    expect(isSessionOwnedMessage("tp_owned")).toBe(true);
    expect(isSessionOwnedMessage("tp_write")).toBe(false);
    expect(wsMessageTier("tp_write")).toBe("operate");
    expect(wsMessageTier("tp_read")).toBe("observe");
    expect(wsMessageTier("tp_owned")).toBe("control");
    expect(classifyWsRoad({ type: "tp_write" })).toEqual({
      action: `plugin:${PLUGIN}:write`,
      resource: { kind: "plugin", ws: "tp_write", pluginId: PLUGIN },
    });
    expect(classifyWsRoad({ type: "tp_read" })?.action).toBe(`plugin:${PLUGIN}:read`);
  });

  it("unregistering a plugin drops its classification (back to fail-closed)", () => {
    registerPluginWsMessageScope(PLUGIN, [{ type: "tp_write", scope: "non-session", tier: "observe" }]);
    unregisterPluginWsMessageScope(PLUGIN);
    expect(classifyBrowserMessage("tp_write")).toBeUndefined();
    expect(wsMessageTier("tp_write")).toBe("operate");
  });

  it("re-registering the same plugin is idempotent and replaces its entries", () => {
    registerPluginWsMessageScope(PLUGIN, [{ type: "tp_write", scope: "non-session", tier: "observe" }]);
    registerPluginWsMessageScope(PLUGIN, [{ type: "tp_write", scope: "non-session", tier: "control" }]);
    expect(wsMessageTier("tp_write")).toBe("control");
  });

  it("refuses to reclassify a core frame type", () => {
    expect(() => registerPluginWsMessageScope(PLUGIN, [{ type: "send_prompt", scope: "non-session", tier: "observe" }])).toThrow(/core/);
    expect(isSessionOwnedMessage("send_prompt")).toBe(true);
    expect(wsMessageTier("send_prompt")).toBe("control");
  });

  it("refuses a type another plugin already owns", () => {
    registerPluginWsMessageScope("other-plugin", [{ type: "tp_write", scope: "non-session", tier: "observe" }]);
    expect(() => registerPluginWsMessageScope(PLUGIN, [{ type: "tp_write", scope: "non-session", tier: "observe" }])).toThrow(/other-plugin/);
    expect(wsMessageTier("tp_write")).toBe("observe");
  });

  it("rejects an invalid access value", () => {
    expect(() => registerPluginWsMessageScope(PLUGIN, [{ type: "tp_x", scope: "non-session", tier: "observe", access: "rw" as never }])).toThrow(/access/);
    expect(classifyBrowserMessage("tp_x")).toBeUndefined();
  });

  it("registers atomically: one invalid entry registers none", () => {
    expect(() =>
      registerPluginWsMessageScope(PLUGIN, [
        { type: "tp_ok", scope: "non-session", tier: "observe" },
        { type: "tp_bad", scope: "session-list" as never, tier: "observe" },
      ]),
    ).toThrow();
    expect(classifyBrowserMessage("tp_ok")).toBeUndefined();
  });
});
