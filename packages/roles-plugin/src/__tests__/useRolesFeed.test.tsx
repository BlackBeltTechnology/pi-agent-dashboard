/**
 * Tests for `useRolesFeed` — the roles plugin's own consumption of the global
 * `roles_list` / `models_list` frames (previously core `useMessageHandler`).
 * See changes: decouple-roles-plugin-bridge-wiring, fix-builtin-role-names-relay.
 *
 * `roles_list` MUST carry `builtinRoleNames`: BuiltInRolesSettings reads it to
 * render the Built-in/Custom split and the "＋ Add custom role" control;
 * dropping it collapses the panel to the flat back-compat layout.
 */

import { createSlotRegistry, PluginContextProvider } from "@blackbelt-technology/dashboard-plugin-runtime/host";
import { act, cleanup, renderHook } from "@testing-library/react";
import type React from "react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { mergeFeedOverConfig } from "../RolesSettingsSection.js";
import { resetRolesFeed, useRolesFeed } from "../useRolesFeed.js";

/** A socket stand-in: only the listener surface `usePluginMessage` uses. */
class FakeSocket extends EventTarget {
  emit(frame: unknown): void {
    this.dispatchEvent(new MessageEvent("message", { data: JSON.stringify(frame) }));
  }
}

function setup(liveSessionId: string | undefined) {
  const ws = new FakeSocket();
  const sent: unknown[] = [];
  const wrapper = ({ children }: { children: React.ReactNode }) => (
    <PluginContextProvider
      registry={createSlotRegistry()}
      send={(m: unknown) => void sent.push(m)}
      ws={ws as unknown as WebSocket}
    >
      {children}
    </PluginContextProvider>
  );
  const hook = renderHook(() => useRolesFeed(liveSessionId), { wrapper });
  return { ws, sent, hook };
}

beforeEach(() => act(() => resetRolesFeed()));
afterEach(cleanup);

describe("useRolesFeed", () => {
  it("returns the roles_list frame, incl. builtinRoleNames", () => {
    const { ws, hook } = setup("s1");
    expect(hook.result.current).toEqual({});
    const builtin = ["planning", "coding", "compact", "fast", "vision", "research"];

    act(() =>
      ws.emit({
        type: "roles_list",
        roles: { fast: "deepseek/deepseek-v4-flash" },
        presets: [],
        activePreset: null,
        builtinRoleNames: builtin,
      }),
    );

    expect(hook.result.current.builtinRoleNames).toEqual(builtin);
    expect(hook.result.current.roles).toEqual({ fast: "deepseek/deepseek-v4-flash" });
  });

  it("keeps models across a roles_list frame, and roles across a models_list frame", () => {
    const { ws, hook } = setup("s1");
    const models = [{ provider: "openai", id: "gpt-4o" }];

    act(() => ws.emit({ type: "roles_list", roles: { fast: "a/b" }, presets: [], activePreset: null, builtinRoleNames: [] }));
    act(() => ws.emit({ type: "models_list", sessionId: "s1", models }));
    expect(hook.result.current).toMatchObject({ roles: { fast: "a/b" }, models });

    act(() => ws.emit({ type: "roles_list", roles: { fast: "c/d" }, presets: [], activePreset: null, builtinRoleNames: [] }));
    expect(hook.result.current).toMatchObject({ roles: { fast: "c/d" }, models });
  });

  it("ignores a models_list frame without a models array", () => {
    const { ws, hook } = setup("s1");
    act(() => ws.emit({ type: "models_list", sessionId: "s1" }));
    expect(hook.result.current.models).toBeUndefined();
  });

  it("outlives the surface: a re-mount sees the last frames at once", () => {
    const first = setup("s1");
    act(() => first.ws.emit({ type: "roles_list", roles: { fast: "a/b" }, presets: [], activePreset: null, builtinRoleNames: [] }));
    first.hook.unmount();
    const second = setup("s1");
    expect(second.hook.result.current.roles).toEqual({ fast: "a/b" });
  });

  it("requests roles and models from the live session on mount", () => {
    const { sent } = setup("s1");
    expect(sent).toEqual([
      { type: "request_roles", sessionId: "s1" },
      { type: "request_models", sessionId: "s1" },
    ]);
  });

  it("requests nothing without a live session", () => {
    const { sent } = setup(undefined);
    expect(sent).toEqual([]);
  });
});

describe("mergeFeedOverConfig", () => {
  it("a field that arrived wins; an absent one keeps the plugin-config value", () => {
    const merged = mergeFeedOverConfig(
      { roles: { fast: "cfg/x" }, presets: [], activePreset: "p", builtinRoleNames: ["fast"] },
      { roles: { fast: "feed/y" } },
    );
    expect(merged).toEqual({ roles: { fast: "feed/y" }, presets: [], activePreset: "p", builtinRoleNames: ["fast"] });
  });

  it("an explicit null activePreset from the feed overrides the config", () => {
    expect(mergeFeedOverConfig({ activePreset: "p" }, { activePreset: null }).activePreset).toBeNull();
  });

  it("tolerates an undefined plugin config", () => {
    expect(mergeFeedOverConfig(undefined, { models: [{ provider: "a", id: "b" }] })).toEqual({ models: [{ provider: "a", id: "b" }] });
  });
});
