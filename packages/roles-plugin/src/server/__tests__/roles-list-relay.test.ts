// @vitest-environment node
//
// Node environment REQUIRED: this suite builds a real Fastify instance. The
// package default environment is jsdom (React client tests).
/**
 * roles-plugin server: relays the bridge's `roles_list` plugin message to every
 * browser as a global (session-less) `roles_list` frame. Replaces the core
 * server's hard-wired `roles_list` forwarding in event-wiring.
 * See change: decouple-roles-plugin-bridge-wiring.
 */

import { DEFAULT_ROLE_NAMES, parseRoleConfig } from "@blackbelt-technology/pi-dashboard-shared/role-schema.js";
import Fastify from "fastify";
import { describe, expect, it, vi } from "vitest";
import registerPlugin, { rolesFrameFromConfig, toRolesListFrame } from "../index.js";

const envelope = (payload: unknown) => ({
  type: "plugin_pi_message",
  sessionId: "s1",
  pluginId: "roles",
  messageType: "roles_list",
  payload,
});

describe("toRolesListFrame", () => {
  it("projects the payload to the frame the client reads, without a sessionId", () => {
    const frame = toRolesListFrame(
      envelope({
        roles: { fast: "a/b" },
        presets: [{ name: "p", roles: { fast: "a/b" } }],
        activePreset: "p",
        builtinRoleNames: ["fast"],
        extra: "dropped",
      }),
    );
    expect(frame).toEqual({
      type: "roles_list",
      roles: { fast: "a/b" },
      presets: [{ name: "p", roles: { fast: "a/b" } }],
      activePreset: "p",
      builtinRoleNames: ["fast"],
    });
    expect(frame).not.toHaveProperty("sessionId");
  });

  it("defaults absent optional fields", () => {
    expect(toRolesListFrame(envelope({ roles: {} }))).toEqual({
      type: "roles_list",
      roles: {},
      presets: [],
      activePreset: null,
      builtinRoleNames: [],
    });
  });

  it("rejects a message without a roles object", () => {
    expect(toRolesListFrame(envelope(null))).toBeUndefined();
    expect(toRolesListFrame(envelope({}))).toBeUndefined();
    expect(toRolesListFrame(envelope({ roles: "x" }))).toBeUndefined();
    expect(toRolesListFrame(undefined)).toBeUndefined();
  });
});

describe("rolesFrameFromConfig", () => {
  it("overlays the default role names and carries presets + the built-in name set", () => {
    const cfg = parseRoleConfig({
      roles: { fast: "a/b" },
      rolePresets: [{ name: "p", roles: { fast: "a/b" } }],
      activePreset: "p",
    });
    const frame = rolesFrameFromConfig(cfg);
    expect(frame).toMatchObject({
      type: "roles_list",
      presets: [{ name: "p", roles: { fast: "a/b" } }],
      activePreset: "p",
      builtinRoleNames: [...DEFAULT_ROLE_NAMES],
    });
    expect(frame.roles).toMatchObject({ fast: "a/b", planning: "" });
    expect(frame).not.toHaveProperty("sessionId");
  });
});

describe("rolesFrameFromConfig as the feed snapshot", () => {
  it("changes for a preset-only edit and a role-name-only edit (the roles map is untouched)", () => {
    const base = { roles: { fast: "a/b" }, rolePresets: [{ name: "p", roles: { fast: "a/b" } }], activePreset: null };
    const snap = (raw: unknown) => JSON.stringify(rolesFrameFromConfig(parseRoleConfig(raw)));
    const before = snap(base);
    expect(snap({ ...base, rolePresets: [{ name: "p", roles: { fast: "c/d" } }] })).not.toBe(before);
    expect(snap({ ...base, roleNames: ["custom"] })).not.toBe(before);
    expect(snap({ ...base, unrelated: 1 })).toBe(before);
  });
});

describe("roles server entry: roles_list relay", () => {
  it("registers a pi handler that broadcasts the frame, and drops a malformed message", async () => {
    const handlers = new Map<string, (msg: unknown, sessionId: string) => void>();
    const broadcast = vi.fn();
    const fastify = Fastify();
    const ctx = {
      logger: { info() {}, warn() {}, error() {} },
      fastify,
      provide: vi.fn(),
      consume: vi.fn(),
      onShutdown: vi.fn(),
      registerPiHandler: (type: string, h: (msg: unknown, sessionId: string) => void) => handlers.set(type, h),
      broadcastToSubscribers: broadcast,
    };
    await registerPlugin(ctx as never);

    const handler = handlers.get("roles_list");
    expect(handler).toBeTypeOf("function");

    handler?.(envelope({ roles: { fast: "a/b" }, presets: [], activePreset: null, builtinRoleNames: [] }), "s1");
    expect(broadcast).toHaveBeenCalledTimes(1);
    expect(broadcast.mock.calls[0]?.[0]).toMatchObject({ type: "roles_list", roles: { fast: "a/b" } });

    handler?.(envelope({ nope: true }), "s1");
    expect(broadcast).toHaveBeenCalledTimes(1);
    await fastify.close();
  });
});
