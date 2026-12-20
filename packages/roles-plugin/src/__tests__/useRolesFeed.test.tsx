/**
 * Tests for `useRolesFeed` — the roles plugin's own consumption of the global
 * `roles_list` / `models_list` frames (previously core `useMessageHandler`).
 * See changes: decouple-roles-plugin-bridge-wiring, fix-builtin-role-names-relay.
 * Since extract-roles-from-core (P6, divergence 2) the roles refresh is the
 * plugin's feed route (`GET /api/plugins/roles/feed`, no pi session needed);
 * only `request_models` still goes to a live pi session.
 *
 * `roles_list` MUST carry `builtinRoleNames`: BuiltInRolesSettings reads it to
 * render the Built-in/Custom split and the "＋ Add custom role" control;
 * dropping it collapses the panel to the flat back-compat layout.
 */

import { createSlotRegistry, PluginContextProvider } from "@blackbelt-technology/dashboard-plugin-runtime/host";
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import type React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { RolesFeedListener } from "../RolesFeedListener.js";
import { mergeFeedOverConfig } from "../RolesSettingsSection.js";
import { resetRolesFeed, useRolesFeed, useRolesFeedFrames } from "../useRolesFeed.js";

/** A socket stand-in: only the listener surface `usePluginMessage` uses. */
class FakeSocket extends EventTarget {
  emit(frame: unknown): void {
    this.dispatchEvent(new MessageEvent("message", { data: JSON.stringify(frame) }));
  }
}

type SessionLike = { id: string; cwd: string; status: string; driver?: string };

function makeWrapper(
  ws: FakeSocket,
  sent: unknown[],
  opts: { sessions?: SessionLike[]; connectionStatus?: "connected" | "disconnected" } = {},
) {
  return ({ children }: { children: React.ReactNode }) => (
    <PluginContextProvider
      registry={createSlotRegistry()}
      send={(m: unknown) => void sent.push(m)}
      ws={ws as unknown as WebSocket}
      sessions={(opts.sessions ?? []) as never}
      connectionStatus={opts.connectionStatus}
    >
      {children}
    </PluginContextProvider>
  );
}

/** The settings surface: the frame subscription (mounted by RolesFeedListener in the shell) + the reader. */
function setup(liveSessionId: string | undefined) {
  const ws = new FakeSocket();
  const sent: unknown[] = [];
  const hook = renderHook(
    () => {
      useRolesFeedFrames();
      return useRolesFeed(liveSessionId);
    },
    { wrapper: makeWrapper(ws, sent) },
  );
  return { ws, sent, hook };
}

const FEED = "/api/plugins/roles/feed";
/** Feed-route GETs made by the code under test; the stub answers 404 (store kept) unless a body is set. */
let feedGets: number;
let feedBody: unknown;
beforeEach(() => {
  act(() => resetRolesFeed());
  feedGets = 0;
  feedBody = undefined;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) => {
      if (url !== FEED) return { ok: false, status: 404, json: async () => null };
      feedGets++;
      return feedBody === undefined ? { ok: false, status: 404, json: async () => null } : { ok: true, status: 200, json: async () => feedBody };
    }),
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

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

  it("on mount: roles from the feed route, models from the live session (no request_roles)", () => {
    const { sent } = setup("s1");
    expect(feedGets).toBe(1);
    expect(sent).toEqual([{ type: "request_models", sessionId: "s1" }]);
  });

  it("without a live session: still loads the roles from the feed route, sends nothing", async () => {
    feedBody = { type: "roles_list", roles: { fast: "a/b" }, presets: [{ name: "P", roles: {} }], activePreset: "P", builtinRoleNames: ["fast"] };
    const { sent, hook } = setup(undefined);
    expect(sent).toEqual([]);
    await waitFor(() => expect(hook.result.current.activePreset).toBe("P"));
    expect(hook.result.current).toMatchObject({ roles: { fast: "a/b" }, presets: [{ name: "P", roles: {} }], builtinRoleNames: ["fast"] });
  });
});

describe("RolesFeedListener (headless, always mounted)", () => {
  const live = [{ id: "s1", cwd: "/x", status: "idle" }];

  it("keeps frames that arrive while no settings surface is mounted", () => {
    const ws = new FakeSocket();
    const sent: unknown[] = [];
    renderHook(() => RolesFeedListener(), { wrapper: makeWrapper(ws, sent, { sessions: live, connectionStatus: "connected" }) });
    act(() => ws.emit({ type: "roles_list", roles: { fast: "a/b" }, presets: [], activePreset: null, builtinRoleNames: ["fast"] }));
    // A settings surface mounted later reads the kept copy at once.
    const reader = renderHook(() => useRolesFeed(undefined), { wrapper: makeWrapper(new FakeSocket(), []) });
    expect(reader.result.current.roles).toEqual({ fast: "a/b" });
  });

  it("refreshes roles (feed route) + models (live session) once connected, and again on reconnect", () => {
    const ws = new FakeSocket();
    const sent: unknown[] = [];
    const first = renderHook(() => RolesFeedListener(), {
      wrapper: makeWrapper(ws, sent, { sessions: live, connectionStatus: "disconnected" }),
    });
    expect(sent).toEqual([]);
    expect(feedGets).toBe(0);
    first.unmount();
    renderHook(() => RolesFeedListener(), { wrapper: makeWrapper(ws, sent, { sessions: live, connectionStatus: "connected" }) });
    expect(feedGets).toBe(1);
    expect(sent).toEqual([{ type: "request_models", sessionId: "s1" }]);
  });

  it("without a live session: refreshes roles only; models prefer a pi session over ACP", () => {
    const none: unknown[] = [];
    renderHook(() => RolesFeedListener(), {
      wrapper: makeWrapper(new FakeSocket(), none, { sessions: [{ id: "e", cwd: "/x", status: "ended" }], connectionStatus: "connected" }),
    });
    expect(none).toEqual([]);
    expect(feedGets).toBe(1);

    const sent: unknown[] = [];
    renderHook(() => RolesFeedListener(), {
      wrapper: makeWrapper(new FakeSocket(), sent, {
        sessions: [
          { id: "acp1", cwd: "/x", status: "idle", driver: "acp" },
          { id: "pi1", cwd: "/x", status: "idle" },
        ],
        connectionStatus: "connected",
      }),
    });
    expect(sent).toEqual([{ type: "request_models", sessionId: "pi1" }]);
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
