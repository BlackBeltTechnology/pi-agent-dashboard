/**
 * Generic bridge seams that name no plugin: the inbound-message handler
 * registry, the dashboard-native command set and the session-ready channel.
 * See change: decouple-roles-plugin-bridge-wiring.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  clearBridgeInboundHandlers,
  DASHBOARD_SESSION_READY_CHANNEL,
  dashboardNativeCommandSet,
  getBridgeInboundHandler,
  registerBridgeInboundHandler,
  registerDashboardNativeCommand,
} from "../dashboard-plugin/bridge-seams.js";

afterEach(() => {
  clearBridgeInboundHandlers();
  dashboardNativeCommandSet().clear();
});

describe("bridge inbound handler registry", () => {
  it("returns the handler registered for a type, and nothing for others", () => {
    const h = vi.fn();
    expect(registerBridgeInboundHandler("verb_a", h)).toBe(true);
    expect(getBridgeInboundHandler("verb_a")).toBe(h);
    expect(getBridgeInboundHandler("verb_b")).toBeUndefined();
  });

  it("the last registration of a type wins (a /reload re-activates the plugin)", () => {
    const first = vi.fn();
    const second = vi.fn();
    registerBridgeInboundHandler("verb_a", first);
    registerBridgeInboundHandler("verb_a", second);
    expect(getBridgeInboundHandler("verb_a")).toBe(second);
  });

  it("ignores an invalid type or handler", () => {
    expect(registerBridgeInboundHandler("", vi.fn())).toBe(false);
    expect(registerBridgeInboundHandler(5 as never, vi.fn())).toBe(false);
    expect(registerBridgeInboundHandler("verb_a", "nope" as never)).toBe(false);
    expect(getBridgeInboundHandler("verb_a")).toBeUndefined();
    expect(getBridgeInboundHandler(undefined)).toBeUndefined();
  });
});

describe("dashboard-native command set", () => {
  it("registers a bare command name into the one live set", () => {
    expect(registerDashboardNativeCommand("native-cmd")).toBe(true);
    expect(dashboardNativeCommandSet().has("native-cmd")).toBe(true);
    // The same process-global instance every time.
    expect(dashboardNativeCommandSet()).toBe(dashboardNativeCommandSet());
  });

  it("ignores empty, slash-prefixed, whitespace-bearing and non-string names", () => {
    for (const bad of ["", "/roles", "two words", 5, null, undefined]) {
      expect(registerDashboardNativeCommand(bad)).toBe(false);
    }
    expect(dashboardNativeCommandSet().size).toBe(0);
  });
});

describe("session-ready channel", () => {
  it("is a reserved dashboard: channel", () => {
    expect(DASHBOARD_SESSION_READY_CHANNEL).toBe("dashboard:session-ready");
  });
});
