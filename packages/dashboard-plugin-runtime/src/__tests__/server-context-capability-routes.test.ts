/**
 * L1 — `ServerPluginContext.registerCapabilityRoute` + `requestPrincipal` bindings (tasks 3.1, 3.2 of
 * add-plugin-capability-routes). The host owns trust and the registry; the context only forwards the call
 * and degrades safely on a host that does not wire it.
 */
import Fastify from "fastify";
import { describe, expect, it, vi } from "vitest";
import { createServerPluginContext, type ServerContextDeps } from "../server/server-context.js";

function baseDeps(extra: Partial<ServerContextDeps> = {}): ServerContextDeps {
  return {
    fastify: Fastify(),
    sessionManager: { listActive: () => [], listAll: () => [], getSession: () => undefined },
    eventStore: { getEvents: () => [], getLatestEvent: () => undefined },
    broadcastToSubscribers: () => {},
    registerPiHandler: () => {},
    registerBrowserHandler: () => {},
    onEvent: () => () => {},
    onSessionEnded: () => () => {},
    onSessionResolved: () => () => {},
    sendToSession: () => false,
    emitEventToSession: () => false,
    sendExtensionMessage: () => false,
    spawnSession: async () => ({ success: false }),
    abortSession: () => false,
    abortSpawnedRun: async () => false,
    registerCwdPolicy: () => {},
    unregisterCwdPolicy: () => {},
    provide: () => {},
    consume: () => undefined,
    consumeAll: () => [],
    getPluginConfig: () => ({}),
    updatePluginConfig: async () => {},
    mintSpawnToken: () => "tok-test",
    renameSession: () => false,
    assignSessionRef: () => false,
    networkGuard: async () => {},
    onShutdown: () => () => {},
    ...extra,
  };
}

describe("ctx.registerCapabilityRoute / ctx.requestPrincipal binding", () => {
  it("forwards the registration to the host binding and returns its handle", () => {
    const off = vi.fn();
    const bound = vi.fn(() => off);
    const ctx = createServerPluginContext(baseDeps({ registerCapabilityRoute: bound }), "x");
    const reg = { prefix: "/api/plugins/x/s/", verify: () => true };
    expect(ctx.registerCapabilityRoute(reg)).toBe(off);
    expect(bound).toHaveBeenCalledWith(reg);
  });

  it("throws on a host that does not wire capability routes (fail closed, never a silent no-op)", () => {
    const ctx = createServerPluginContext(baseDeps(), "x");
    expect(() => ctx.registerCapabilityRoute({ prefix: "/api/plugins/x/s/", verify: () => true })).toThrow(/not available on this host/);
  });

  it("requestPrincipal forwards to the host and answers null where the host does not wire it", () => {
    const request = { id: "r" };
    const wired = createServerPluginContext(baseDeps({ requestPrincipal: () => ({ kind: "local-operator" }) }), "x");
    expect(wired.requestPrincipal(request)).toEqual({ kind: "local-operator" });
    expect(createServerPluginContext(baseDeps(), "x").requestPrincipal(request)).toBeNull();
  });
});
