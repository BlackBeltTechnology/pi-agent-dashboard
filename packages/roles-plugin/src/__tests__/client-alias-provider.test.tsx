/**
 * Task 3.3: the roles plugin's browser `@` alias provider in the runtime alias
 * registry — `resolving` until the first snapshot (initial `GET /api/roles`),
 * then resolved through the shared resolver copy; every `roles_list` frame
 * fires `subscribe`, so a mounted registry consumer re-renders without a
 * remount (live update); a late initial GET never overwrites a frame; client
 * init registers the provider + the `applyRolePreset` home-verb handler.
 * See change: extract-roles-from-core.
 */
import { registerAliasProvider } from "@blackbelt-technology/dashboard-plugin-runtime";
import {
  aliasScope,
  createSlotRegistry,
  getHomeVerbHandler,
  hasAliasProvider,
  listAliases,
  PluginContextProvider,
  resolveAlias,
  useAliasResolution,
} from "@blackbelt-technology/dashboard-plugin-runtime/host";
import { __resetAliasRegistryForTests } from "@blackbelt-technology/dashboard-plugin-runtime/test-support";
import { act, cleanup, renderHook } from "@testing-library/react";
import type React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readRecordedGolden } from "../../../dashboard-plugin-runtime/src/test-support/alias-fixture.js";
import { createRoleBrowserAliasProvider } from "../client-alias-provider.js";
import { resetRolesFeed, useRolesFeedFrames } from "../useRolesFeed.js";

class FakeSocket extends EventTarget {
  emit(frame: unknown): void {
    this.dispatchEvent(new MessageEvent("message", { data: JSON.stringify(frame) }));
  }
}

function wrapper(ws: FakeSocket) {
  return ({ children }: { children: React.ReactNode }) => (
    <PluginContextProvider registry={createSlotRegistry()} send={() => {}} ws={ws as unknown as WebSocket} sessions={[] as never}>
      {children}
    </PluginContextProvider>
  );
}

const rolesBody = (config: string) => readRecordedGolden<{ body: unknown }>(`roles-read/${config}|GET /api/roles`).body;
const okFetch = (body: unknown) => vi.fn(async () => new Response(JSON.stringify(body), { status: 200 })) as unknown as typeof fetch;
const frame = (roles: Record<string, string>) => ({ type: "roles_list", roles, presets: [], activePreset: null, builtinRoleNames: ["fast"] });

beforeEach(() => {
  __resetAliasRegistryForTests();
  act(() => resetRolesFeed());
});
afterEach(() => {
  cleanup();
  __resetAliasRegistryForTests();
});

describe("browser alias provider: loading handshake", () => {
  it("answers resolving before the first snapshot, then resolves from GET /api/roles", async () => {
    const provider = createRoleBrowserAliasProvider();
    registerAliasProvider("roles", provider);
    expect(resolveAlias("@planning")).toEqual({ state: "resolving" });
    expect(provider.list()).toBeUndefined();
    expect(listAliases()).toEqual([]);

    const cb = vi.fn();
    provider.subscribe(cb);
    await provider.load(okFetch(rolesBody("standard")));
    expect(cb).toHaveBeenCalledTimes(1);
    expect(resolveAlias("@planning")).toEqual({ state: "resolved", literal: "anthropic/claude-opus-4-5", model: "anthropic/claude-opus-4-5" });
    // Ref level beats the literal level (registry), literal level applies otherwise.
    expect(resolveAlias("@fast")).toMatchObject({ state: "resolved", model: "anthropic/claude-haiku-4-5", level: "low" });
    expect(resolveAlias("@fast:high")).toMatchObject({ state: "resolved", model: "anthropic/claude-haiku-4-5", level: "high" });
    // Unassigned: today's texts from the shared resolver copy.
    expect(resolveAlias("@compact")).toEqual({
      state: "unresolved",
      reason: "role 'compact' not configured yet",
      error: 'Role "@compact" is not assigned in ~/.pi/agent/providers.json#roles.',
    });
    expect(listAliases().find((a) => a.name === "planning")).toEqual({
      name: "planning",
      literal: "anthropic/claude-opus-4-5",
      meta: { builtin: true },
    });
  });

  it("stays resolving when the roles API fails, until a roles_list frame arrives", async () => {
    const ws = new FakeSocket();
    renderHook(() => useRolesFeedFrames(), { wrapper: wrapper(ws) });
    const provider = createRoleBrowserAliasProvider();
    registerAliasProvider("roles", provider);
    await provider.load(vi.fn(async () => new Response("", { status: 404 })) as unknown as typeof fetch);
    expect(resolveAlias("@fast")).toEqual({ state: "resolving" });
    act(() => ws.emit(frame({ fast: "openai/gpt-5-mini" })));
    expect(resolveAlias("@fast")).toEqual({ state: "resolved", literal: "openai/gpt-5-mini", model: "openai/gpt-5-mini" });
  });
});

describe("browser alias provider: live update", () => {
  it("fires subscribe on every roles_list frame and re-renders a mounted consumer", async () => {
    const ws = new FakeSocket();
    renderHook(() => useRolesFeedFrames(), { wrapper: wrapper(ws) });
    const provider = createRoleBrowserAliasProvider();
    registerAliasProvider("roles", provider);
    await provider.load(okFetch(rolesBody("standard")));
    const cb = vi.fn();
    provider.subscribe(cb);
    const consumer = renderHook(() => useAliasResolution("@planning"));
    expect(consumer.result.current).toMatchObject({ state: "resolved", model: "anthropic/claude-opus-4-5" });

    act(() => ws.emit(frame({ planning: "openai/gpt-5" })));
    expect(cb).toHaveBeenCalledTimes(1);
    expect(consumer.result.current).toMatchObject({ state: "resolved", model: "openai/gpt-5" });

    act(() => ws.emit(frame({ planning: "openai/gpt-5" }))); // same content: still fires
    expect(cb).toHaveBeenCalledTimes(2);
    act(() => ws.emit(frame({ planning: "" })));
    expect(consumer.result.current).toMatchObject({ state: "unresolved", reason: "role 'planning' not configured yet" });
  });

  it("a late initial GET never overwrites a frame", async () => {
    const ws = new FakeSocket();
    renderHook(() => useRolesFeedFrames(), { wrapper: wrapper(ws) });
    const provider = createRoleBrowserAliasProvider();
    registerAliasProvider("roles", provider);
    act(() => ws.emit(frame({ planning: "openai/gpt-5" })));
    await provider.load(okFetch(rolesBody("standard")));
    expect(resolveAlias("@planning")).toMatchObject({ state: "resolved", model: "openai/gpt-5" });
  });
});

describe("browser alias provider: scope (active named preset, P5)", () => {
  it("names the active named preset from GET /api/roles, then follows roles_list frames", async () => {
    const ws = new FakeSocket();
    renderHook(() => useRolesFeedFrames(), { wrapper: wrapper(ws) });
    const provider = createRoleBrowserAliasProvider();
    registerAliasProvider("roles", provider);
    expect(aliasScope()).toBeNull(); // no snapshot yet
    const body = {
      data: [
        { preset: null, active: false, roles: [{ role: "validate", ref: null }] },
        { preset: "Free", active: true, roles: [] },
      ],
    };
    await provider.load(okFetch(body));
    expect(provider.scope?.()).toBe("Free");
    expect(aliasScope()).toBe("Free");
    act(() => ws.emit({ ...frame({ validate: "" }), activePreset: "Pro" }));
    expect(aliasScope()).toBe("Pro");
    act(() => ws.emit(frame({ validate: "" }))); // activePreset null → live group
    expect(aliasScope()).toBeNull();
  });
});

describe("client-plugin init", () => {
  it("registers the @ provider and the applyRolePreset handler synchronously on entry evaluation", async () => {
    const get = okFetch(rolesBody("standard"));
    vi.stubGlobal("fetch", get);
    try {
      expect(hasAliasProvider("@")).toBe(false);
      const entry = await import("../index.js");
      expect(hasAliasProvider("@")).toBe(true);
      expect(getHomeVerbHandler("applyRolePreset")?.tiers).toEqual(["first-party"]);
      expect(get).toHaveBeenCalledWith("/api/roles");
      expect(entry.initRolesClient()).toBe(entry.initRolesClient());
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
