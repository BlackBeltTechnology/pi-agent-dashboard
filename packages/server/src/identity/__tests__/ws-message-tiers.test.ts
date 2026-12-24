/**
 * WS message → tier map is total over the browser protocol.
 * `ws-message-scope.test.ts` proves SESSION_OWNED ∪ SESSION_LIST ∪ NON_SESSION
 * equals the `BrowserToServerMessage` union, so equality with that set here
 * makes the tier map total transitively. See change: add-passkey-user-auth.
 */
import { WS_MESSAGE_TIERS, wsMessageTier } from "@blackbelt-technology/pi-dashboard-shared/ws-message-tiers.js";
import { afterEach, describe, expect, it } from "vitest";
import {
  classifyBrowserMessage,
  NON_SESSION_MESSAGES,
  registerPluginWsMessageScope,
  SESSION_LIST_MESSAGES,
  SESSION_OWNED_MESSAGES,
  unregisterPluginWsMessageScope,
} from "../ws-message-scope.js";

const protocol = new Set([...SESSION_OWNED_MESSAGES, ...SESSION_LIST_MESSAGES, ...NON_SESSION_MESSAGES]);

describe("WS_MESSAGE_TIERS", () => {
  it("lists exactly the protocol's browser→server types", () => {
    expect([...protocol].filter((t) => !Object.hasOwn(WS_MESSAGE_TIERS, t))).toEqual([]);
    expect(Object.keys(WS_MESSAGE_TIERS).filter((t) => !protocol.has(t))).toEqual([]);
  });

  it("E16: dead architect_prompt_response is gone from the protocol sets and the tier map (it now fails closed at operate)", () => {
    expect(protocol.has("architect_prompt_response")).toBe(false);
    expect(Object.hasOwn(WS_MESSAGE_TIERS, "architect_prompt_response")).toBe(false);
    expect(wsMessageTier("architect_prompt_response")).toBe("operate");
  });

  it("X9: flows_open_ack is no core literal — the flows plugin declares it observe-tier, session-owned (add-flow-open-tool)", () => {
    expect(Object.hasOwn(WS_MESSAGE_TIERS, "flows_open_ack")).toBe(false);
    expect(SESSION_OWNED_MESSAGES.has("flows_open_ack")).toBe(false);
    registerPluginWsMessageScope("flows", [{ type: "flows_open_ack", scope: "session", tier: "observe" }]);
    try {
      expect(wsMessageTier("flows_open_ack")).toBe("observe");
      expect(classifyBrowserMessage("flows_open_ack")).toBe("session");
    } finally {
      unregisterPluginWsMessageScope("flows");
    }
  });

  it("unlisted (e.g. plugin-registered) types fail closed at operate", () => {
    expect(wsMessageTier("some_plugin_message")).toBe("operate");
    expect(wsMessageTier("__proto__")).toBe("operate");
  });

  it("craft-web live-control claim / result / gone messages fail closed at operate (observe and control sockets cannot claim)", () => {
    for (const t of ["craft-web/control-claim", "craft-web/control-result", "craft-web/control-gone"]) {
      expect(Object.hasOwn(WS_MESSAGE_TIERS, t), t).toBe(false);
      expect(wsMessageTier(t), t).toBe("operate");
    }
  });

  it("matches the REST tiers of the equivalent routes", () => {
    expect(wsMessageTier("subscribe")).toBe("observe");
    expect(wsMessageTier("send_prompt")).toBe("control"); // POST /api/session/:id/prompt
    expect(wsMessageTier("abort")).toBe("control"); // POST /api/session/:id/abort
    expect(wsMessageTier("spawn_session")).toBe("control"); // POST /api/session/spawn
    expect(wsMessageTier("force_kill")).toBe("operate"); // lifecycle action-level operate
    expect(wsMessageTier("kill_process")).toBe("operate");
    expect(wsMessageTier("create_terminal")).toBe("operate");
    expect(wsMessageTier("grant_response")).toBe("operate"); // POST /api/access/prompts/:id
  });
});

/**
 * E33: no browser-plugin frame literal lives in a core table; the plugin declares
 * them at load (golden table: `browser-plugin/src/__tests__/protocol-types.test.ts`,
 * wiring: `browser-plugin/src/server/__tests__/index.test.ts`).
 */
describe("plugin frames are not core (E33)", () => {
  const pluginFrame = "some_plugin_frame";
  afterEach(() => unregisterPluginWsMessageScope("browser"));

  it("an unregistered plugin frame fails closed at operate and is unclassified", () => {
    expect(Object.hasOwn(WS_MESSAGE_TIERS, pluginFrame)).toBe(false);
    expect(classifyBrowserMessage(pluginFrame)).toBeUndefined();
    expect(wsMessageTier(pluginFrame)).toBe("operate");
  });

  it("once the plugin registers it, the declared scope and tier apply", () => {
    registerPluginWsMessageScope("browser", [{ type: pluginFrame, scope: "non-session", tier: "control" }]);
    expect(classifyBrowserMessage(pluginFrame)).toBe("non-session");
    expect(wsMessageTier(pluginFrame)).toBe("control");
  });
});

/** E59: the WS tables no longer carry the retired flow message types. See change: update-flows-plugin. */
describe("WS tables drop flow_control / flow_management (E59)", () => {
  it("tier, scope and road tables have no flow key; plugin_action is present in each", async () => {
    const { classifyWsRoad } = await import("../ws-road-classification.js");
    for (const t of ["flow_control", "flow_management"]) {
      expect(t in WS_MESSAGE_TIERS, t).toBe(false);
      expect(NON_SESSION_MESSAGES.has(t), t).toBe(false);
      expect(SESSION_OWNED_MESSAGES.has(t), t).toBe(false);
      expect(SESSION_LIST_MESSAGES.has(t), t).toBe(false);
      expect(classifyWsRoad({ type: t }), t).toBeUndefined();
    }
    expect(WS_MESSAGE_TIERS.plugin_action).toBe("operate");
    expect(NON_SESSION_MESSAGES.has("plugin_action") || SESSION_OWNED_MESSAGES.has("plugin_action")).toBe(true);
    expect(classifyWsRoad({ type: "plugin_action", pluginId: "flows" })).toBeDefined();
  });
});

/** See change: worktree-init-confirm-over-ws (test-plan #E9). */
describe("worktree_init_confirm classification", () => {
  it("#E9 is operate tier, non-session and access.write", async () => {
    const { classifyWsRoad } = await import("../ws-road-classification.js");
    expect(WS_MESSAGE_TIERS.worktree_init_confirm).toBe("operate");
    expect(classifyBrowserMessage("worktree_init_confirm")).toBe("non-session");
    expect(classifyWsRoad({ type: "worktree_init_confirm" })).toMatchObject({ action: "access.write" });
  });
});
