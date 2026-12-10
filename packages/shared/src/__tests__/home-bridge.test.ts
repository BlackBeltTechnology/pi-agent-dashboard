/**
 * Home-frame bridge protocol v1: envelope/payload validation, tier allowlist,
 * route + asset-path confinement.
 * See change: add-welcome-tutorial (home-frame-bridge spec).
 */
import { describe, expect, it } from "vitest";
import {
  HOME_DIALOG_IDS,
  HOME_FRAME_VERBS,
  HOME_STATUS_FIELDS,
  homeEnvelope,
  homeVerbAccess,
  isAllowedHomeNavigation,
  isHomeAssetServed,
  parseHomeFrameMessage,
  validateHomeAssetPath,
} from "../home-bridge.js";

const env = (type: string, payload?: unknown, extra: Record<string, unknown> = {}) => ({ pi: "home", v: 1, type, payload, ...extra });

describe("parseHomeFrameMessage", () => {
  it("accepts a well-formed navigate", () => {
    const r = parseHomeFrameMessage(env("navigate", { to: "/settings/providers" }, { id: "n1" }));
    expect(r).toEqual({ ok: true, value: { type: "navigate", id: "n1", payload: { to: "/settings/providers" } } });
  });

  it("refreshShots: payload is optional; {reset:true} asks for the shipped shots; anything else is refused", () => {
    expect(parseHomeFrameMessage(env("refreshShots", { reset: true }))).toEqual({ ok: true, value: { type: "refreshShots", payload: { reset: true } } });
    expect(parseHomeFrameMessage(env("refreshShots", { reset: false }))).toEqual({ ok: true, value: { type: "refreshShots" } });
    expect(parseHomeFrameMessage(env("refreshShots", {}))).toEqual({ ok: true, value: { type: "refreshShots" } });
    for (const bad of [{ reset: "yes" }, { reset: 1 }, { reset: true, lang: "hu" }, { lang: "hu" }, "reset", [true], null]) {
      expect(parseHomeFrameMessage(env("refreshShots", bad)), JSON.stringify(bad)).toEqual({ ok: false, reason: "bad-schema" });
    }
  });

  it("accepts ready and refreshShots without payload", () => {
    expect(parseHomeFrameMessage(env("ready"))).toEqual({ ok: true, value: { type: "ready" } });
    expect(parseHomeFrameMessage(env("refreshShots"))).toEqual({ ok: true, value: { type: "refreshShots" } });
  });

  it.each([
    [null, "bad-envelope"],
    ["string", "bad-envelope"],
    [[], "bad-envelope"],
    [{ pi: "other", v: 1, type: "ready" }, "bad-envelope"],
    [{ pi: "home", v: 1 }, "bad-envelope"],
    [{ pi: "home", v: 1, type: "ready", id: 5 }, "bad-envelope"],
    [{ pi: "home", v: 2, type: "ready" }, "bad-version"],
    [{ pi: "home", type: "ready" }, "bad-version"],
    [env("teleport", {}), "unknown-verb"],
  ])("rejects %j as %s", (data, reason) => {
    expect(parseHomeFrameMessage(data)).toEqual({ ok: false, reason });
  });

  it("rejects bad payload schemas", () => {
    for (const bad of [
      env("navigate"),
      env("navigate", { to: 3 }),
      env("openDialog", { id: "delete-everything" }),
      env("openDialog", {}),
      env("spawn", { prompt: "" }),
      env("spawn", { prompt: "  " }),
      env("spawn", { prompt: "x".repeat(8001) }),
      env("spawn", { prompt: "x", cwd: 7 }),
      env("applyRolePreset", { roles: {} }),
      env("applyRolePreset", { roles: { "bad name": "a/b" } }),
      env("applyRolePreset", { roles: { coding: "no-slash" } }),
      env("applyRolePreset", { roles: { coding: "a/b c" } }),
      env("asset", {}),
    ]) {
      expect(parseHomeFrameMessage(bad), JSON.stringify(bad)).toEqual({ ok: false, reason: expect.stringMatching(/bad-schema/) });
    }
  });

  it("accepts every dialog id and a role preset with levels", () => {
    for (const id of HOME_DIALOG_IDS) expect(parseHomeFrameMessage(env("openDialog", { id })).ok).toBe(true);
    const r = parseHomeFrameMessage(env("applyRolePreset", { roles: { coding: "anthropic/claude-sonnet-4:high", fast: "openai/gpt-5-mini" } }));
    expect(r.ok).toBe(true);
  });

  it("flags bad asset paths as bad-path", () => {
    expect(parseHomeFrameMessage(env("asset", { path: "../../.pi/agent/auth.json" }))).toEqual({ ok: false, reason: "bad-path" });
    expect(parseHomeFrameMessage(env("asset", { path: "shots/a.webp" }))).toEqual({
      ok: true,
      value: { type: "asset", payload: { path: "shots/a.webp" } },
    });
  });

  it("covers every verb", () => {
    expect([...HOME_FRAME_VERBS].sort()).toEqual(["applyRolePreset", "asset", "navigate", "openDialog", "ready", "refreshShots", "spawn"]);
  });
});

describe("homeVerbAccess", () => {
  it("first-party may use every verb", () => {
    for (const v of HOME_FRAME_VERBS) expect(homeVerbAccess(v, "first-party")).toBe("allow");
  });
  it("other tier: ready/navigate/asset allowed, spawn confirm, rest denied", () => {
    expect(homeVerbAccess("ready", "other")).toBe("allow");
    expect(homeVerbAccess("navigate", "other")).toBe("allow");
    expect(homeVerbAccess("asset", "other")).toBe("allow");
    expect(homeVerbAccess("spawn", "other")).toBe("confirm");
    expect(homeVerbAccess("openDialog", "other")).toBe("deny");
    expect(homeVerbAccess("applyRolePreset", "other")).toBe("deny");
    expect(homeVerbAccess("refreshShots", "other")).toBe("deny");
  });
});

describe("validateHomeAssetPath", () => {
  it.each(["shots/en/light/a.webp", "a.webp", "dir/sub dir/file.png"])("accepts %s", (p) => {
    expect(validateHomeAssetPath(p)).toBe(p);
  });

  it.each([
    "",
    "/etc/passwd",
    "../x",
    "a/../x",
    "a/./b",
    "./a",
    "a//b",
    "a/",
    "a\\b",
    "..\\x",
    "%2e%2e/x",
    "a/%2E%2E/x",
    "a%2fb",
    "a%5cb",
    "a%252e",
    "http://evil/x",
    "file:///etc/passwd",
    "javascript:alert(1)",
    "C:\\x",
    "a?b=1",
    "a#b",
    "a\u0000b",
    "x".repeat(513),
  ])("rejects %j", (p) => {
    expect(validateHomeAssetPath(p)).toBeNull();
  });
});

describe("spawn prompt: bidi / zero-width control characters", () => {
  it.each(["\u202A", "\u202B", "\u202C", "\u202D", "\u202E", "\u2066", "\u2067", "\u2068", "\u2069", "\u200B", "\u200C", "\u200D", "\u200E", "\u200F"])(
    "rejects %j in the prompt or cwd as bad-schema",
    (ch) => {
      expect(parseHomeFrameMessage(env("spawn", { prompt: `run ${ch}ls` }))).toEqual({ ok: false, reason: "bad-schema" });
      expect(parseHomeFrameMessage(env("spawn", { prompt: "ok", cwd: `/tmp/a${ch}b` }))).toEqual({ ok: false, reason: "bad-schema" });
    },
  );
  it("still accepts ordinary prompts, newlines and non-Latin text", () => {
    expect(parseHomeFrameMessage(env("spawn", { prompt: "első sor\nzweite 你好 ✓" })).ok).toBe(true);
  });
});

describe("validateHomeAssetPath: dot segments and secrets-shaped paths", () => {
  it.each([".env", ".git/config", ".pi/home.json", "en/.env", "a/.hidden/b", ".npmrc", "shots/.x"])("rejects dot segment %j", (p) => {
    expect(validateHomeAssetPath(p)).toBeNull();
  });
  it("flags a dotfile asset as bad-path", () => {
    expect(parseHomeFrameMessage(env("asset", { path: ".env" }))).toEqual({ ok: false, reason: "bad-path" });
    expect(parseHomeFrameMessage(env("asset", { path: ".pi/home.json" }))).toEqual({ ok: false, reason: "bad-path" });
  });
  it("still accepts a name that merely contains a dot", () => {
    expect(validateHomeAssetPath("en/a.b.webp")).toBe("en/a.b.webp");
  });
});

describe("isHomeAssetServed (asset confinement to the entry subtree + shots/)", () => {
  const entries = ["en/index.html", "hu/index.html"];
  it.each(["shots/en/light/x.webp", "shots/a.webp", "en/index.html", "en/chunks/a.js", "hu/img/b.png"])("serves %s", (p) => {
    expect(isHomeAssetServed(p, entries)).toBe(true);
  });
  it.each([".env", ".git/config", "node_modules/x", "node_modules/x/y.js", ".pi/home.json", "package.json", "src/secret.ts", "zh-CN/index.html", "en/.env", "shots"])(
    "refuses %s",
    (p) => {
      expect(isHomeAssetServed(p, entries)).toBe(false);
    },
  );
  it("nested entry dir: only that subtree", () => {
    expect(isHomeAssetServed("pages/en/a.png", ["pages/en/index.html"])).toBe(true);
    expect(isHomeAssetServed("pages/other/a.png", ["pages/en/index.html"])).toBe(false);
    expect(isHomeAssetServed("pages/a.png", ["pages/en/index.html"])).toBe(false);
  });
  it("root-level entry: root files only (no subtree besides shots/), still no dot segments", () => {
    expect(isHomeAssetServed("app.js", ["index.html"])).toBe(true);
    expect(isHomeAssetServed("shots/a.webp", ["index.html"])).toBe(true);
    expect(isHomeAssetServed("src/secret.ts", ["index.html"])).toBe(false);
    expect(isHomeAssetServed(".env", ["index.html"])).toBe(false);
  });
  it("refuses a path that is not a valid asset path", () => {
    expect(isHomeAssetServed("../en/a.png", entries)).toBe(false);
    expect(isHomeAssetServed("en/../.env", entries)).toBe(false);
  });
});

describe("isAllowedHomeNavigation", () => {
  const SELF = "L2hvbWUvdQ";
  const OTHER = "L2V0Yy9wYXNzd2Q";
  it.each([
    "/",
    "/settings",
    "/settings/providers",
    "/settings/plugins/roles",
    "/settings/default-model?scroll=roles",
    `/folder/${SELF}`,
    `/folder/${SELF}/`,
    `/folder/${SELF}/kb`,
    `/folder/${SELF}/settings/add-ons`,
  ])("allows %s", (to) => {
    expect(isAllowedHomeNavigation(to, SELF)).toBe(true);
  });

  it.each([
    "",
    "settings",
    "//evil.com",
    "https://evil.com",
    "javascript:alert(1)",
    "/session/abc",
    "/api/health",
    "/settings/../api/x",
    "/settings/%2e%2e/api",
    "/settings/a%2fb",
    "/settings/a\\b",
    "/settings#x",
    "/settings\u0000",
    "/settingsx",
    `/folder/${OTHER}`,
    `/folder/${OTHER}/kb`,
    "/folder",
    "/folder/",
    `/folder/${SELF}/../${OTHER}`,
    `/folder/${SELF}/%2e%2e/x`,
    "/x".repeat(1100),
  ])("rejects %j", (to) => {
    expect(isAllowedHomeNavigation(to, SELF)).toBe(false);
  });

  it("refuses the folder route when self is empty", () => {
    expect(isAllowedHomeNavigation("/folder/x", "")).toBe(false);
  });
});

describe("homeEnvelope / status fields", () => {
  it("wraps parent messages in the v1 envelope", () => {
    expect(homeEnvelope({ type: "lang", payload: { lang: "hu" } })).toEqual({ pi: "home", v: 1, type: "lang", payload: { lang: "hu" } });
    const buf = new ArrayBuffer(1);
    expect(homeEnvelope({ type: "assetResult", id: "a1", payload: { ok: true, path: "p", contentType: "image/webp", buffer: buf } })).toMatchObject({
      id: "a1",
      type: "assetResult",
    });
  });

  it("pins the status field allowlist", () => {
    expect([...HOME_STATUS_FIELDS]).toEqual([
      "providersConnected",
      "pinnedCount",
      "sessionCount",
      "plugins",
      "tunnel",
      "pairedDevices",
      "authConfigured",
      "trustedHasLoopback",
      "features",
      "models",
      "roles",
    ]);
  });
});
