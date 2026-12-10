import {
  HOME_FRAME_VERBS,
  type HomeFrameMessage,
  parseHomeFrameMessage,
} from "@blackbelt-technology/pi-dashboard-shared/home-bridge.js";
import { describe, expect, it } from "vitest";
import { frameEnvelope, parseHomeParentMessage } from "../protocol";

const env = (type: string, payload: unknown, extra: Record<string, unknown> = {}) => ({ pi: "home", v: 1, type, payload, ...extra });

describe("frameEnvelope → shared parseHomeFrameMessage", () => {
  const messages: HomeFrameMessage[] = [
    { type: "ready" },
    { type: "navigate", payload: { to: "/settings/providers" } },
    { type: "openDialog", payload: { id: "pin" } },
    { type: "spawn", payload: { prompt: "hello" } },
    { type: "spawn", payload: { prompt: "hello", cwd: "/tmp/x" } },
    { type: "applyRolePreset", payload: { roles: { coding: "anthropic/claude-sonnet" } } },
    { type: "refreshShots" },
    { type: "refreshShots", payload: { reset: true } },
    { type: "asset", id: "asset-1", payload: { path: "shots/en/dark/anatomy.webp" } },
  ];

  it("covers every frame verb", () => {
    expect(new Set(messages.map((m) => m.type))).toEqual(new Set(HOME_FRAME_VERBS));
  });

  for (const msg of messages) {
    it(`the real validator accepts the ${msg.type} envelope`, () => {
      const parsed = parseHomeFrameMessage(frameEnvelope(msg));
      expect(parsed).toEqual({ ok: true, value: msg });
    });
  }
});

describe("parseHomeParentMessage", () => {
  it("accepts theme and keeps only --custom-property string vars", () => {
    const msg = parseHomeParentMessage(
      env("theme", { mode: "light", name: "base", vars: { "--bg-primary": "#fff", color: "red", "--n": 3, "--ok": "1px" } }),
    );
    expect(msg).toEqual({ type: "theme", payload: { mode: "light", name: "base", vars: { "--bg-primary": "#fff", "--ok": "1px" } } });
  });

  it("accepts lang, rejects empty lang", () => {
    expect(parseHomeParentMessage(env("lang", { lang: "hu" }))).toEqual({ type: "lang", payload: { lang: "hu" } });
    expect(parseHomeParentMessage(env("lang", { lang: "" }))).toBeNull();
  });

  it("accepts a status with every allowlisted field, rejects a partial one", () => {
    const status = {
      providersConnected: 1,
      pinnedCount: 0,
      sessionCount: 0,
      plugins: {},
      tunnel: { status: "off", provider: "zrok" },
      pairedDevices: 0,
      authConfigured: false,
      trustedHasLoopback: false,
      features: { remoteAccessSafe: true },
      models: [],
      roles: {},
    };
    expect(parseHomeParentMessage(env("status", status))).toEqual({ type: "status", payload: status });
    const { roles: _r, ...partial } = status;
    expect(parseHomeParentMessage(env("status", partial))).toBeNull();
  });

  it("accepts assetResult ok (ArrayBuffer) and error, rejects a non-buffer", () => {
    const buffer = new Uint8Array([1, 2, 3]).buffer;
    expect(
      parseHomeParentMessage(env("assetResult", { ok: true, path: "a.webp", contentType: "image/webp", buffer }, { id: "asset-1" })),
    ).toEqual({ type: "assetResult", id: "asset-1", payload: { ok: true, path: "a.webp", contentType: "image/webp", buffer } });
    expect(parseHomeParentMessage(env("assetResult", { ok: false, path: "a", error: "not-found" }, { id: "x" }))).toEqual({
      type: "assetResult",
      id: "x",
      payload: { ok: false, path: "a", error: "not-found" },
    });
    expect(parseHomeParentMessage(env("assetResult", { ok: true, path: "a", contentType: "t", buffer: "no" }, { id: "x" }))).toBeNull();
    expect(parseHomeParentMessage(env("assetResult", { ok: false, path: "a", error: "weird" }, { id: "x" }))).toBeNull();
    expect(parseHomeParentMessage(env("assetResult", { ok: false, path: "a", error: "failed" }))).toBeNull();
  });

  it("rejects foreign envelopes, wrong version and unknown types", () => {
    expect(parseHomeParentMessage(null)).toBeNull();
    expect(parseHomeParentMessage("x")).toBeNull();
    expect(parseHomeParentMessage({ pi: "other", v: 1, type: "lang", payload: { lang: "en" } })).toBeNull();
    expect(parseHomeParentMessage({ pi: "home", v: 2, type: "lang", payload: { lang: "en" } })).toBeNull();
    expect(parseHomeParentMessage(env("navigate", { to: "/" }))).toBeNull();
  });
});
