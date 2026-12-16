/**
 * Browser plugin wire protocol (moved out of core `shared` — change:
 * decouple-browser-plugin-protocol). Frame `type` strings are wire-compatible
 * with the former `shared/browser-protocol.ts` definitions.
 */
import { describe, expect, it } from "vitest";
import {
  BROWSER_HOST_CLIENT_TYPES,
  BROWSER_HOST_SERVER_TYPES,
  BROWSER_PLUGIN_WS_SCOPES,
  type BrowserHostClientMessage,
  type BrowserHostServerMessage,
  type BrowserRelayFrameMessage,
  type BrowserRelayInputMessage,
  type BrowserRelayStatusMessage,
} from "../protocol.js";

// Failure branches below are `false`, not `never`: `AssertTrue<never>` type-checks (`never extends true`).
type AssertTrue<T extends true> = T;
// Frame/status must NEVER carry the relay guid or a profile token — a
// type-level check makes adding one a compile error (spec F2).
export type _FrameHasNoGuidField = AssertTrue<"guid" extends keyof BrowserRelayFrameMessage ? false : true>;
export type _StatusHasNoTokenField = AssertTrue<"token" extends keyof BrowserRelayStatusMessage ? false : true>;
export type _FrameHasNoSecretKeys = AssertTrue<
  Extract<keyof BrowserRelayFrameMessage, "guid" | "token"> extends never ? true : false
>;
export type _StatusHasNoSecretKeys = AssertTrue<
  Extract<keyof BrowserRelayStatusMessage, "guid" | "token"> extends never ? true : false
>;
// Runtime name lists track the unions exactly (add-operator-browser-relay E32).
export type _ListCoversClient = AssertTrue<
  BrowserHostClientMessage["type"] extends (typeof BROWSER_HOST_CLIENT_TYPES)[number] ? true : false
>;
export type _ListCoversServer = AssertTrue<
  BrowserHostServerMessage["type"] extends (typeof BROWSER_HOST_SERVER_TYPES)[number] ? true : false
>;
export type _HostDirectionsDisjoint = AssertTrue<
  Extract<BrowserHostClientMessage["type"], BrowserHostServerMessage["type"]> extends never ? true : false
>;

// add-browser-relay (test-plan #E29): the relay viewer payloads are wire
// messages, so a leaked secret would be a real exfiltration path.
describe("browser relay payloads never carry secrets (E29)", () => {
  const GUID = "0123456789abcdef0123456789abcdef";
  const TOKEN = "s3cr3t-pairing-token";

  it("serialized frame holds no guid or token", () => {
    const frame: BrowserRelayFrameMessage = {
      type: "browser_relay_frame",
      instanceId: "inst-1",
      tabId: 7,
      jpegBase64: "AAAA",
      metadata: { deviceWidth: 1280, deviceHeight: 800, timestamp: 1 },
    };
    const json = JSON.stringify(frame);
    for (const needle of [GUID, TOKEN, "guid", "token"]) expect(json).not.toContain(needle);
  });

  it("serialized status holds no guid or token", () => {
    const status: BrowserRelayStatusMessage = {
      type: "browser_relay_status",
      auditSeq: 4,
      instances: [
        {
          instanceId: "inst-1",
          profileDirectory: "Default",
          host: "dashboard",
          state: "connected",
          tabs: [{ tabId: 7, title: "t", url: "https://a.test/", state: "live" }],
        },
      ],
    };
    const json = JSON.stringify(status);
    for (const needle of [GUID, TOKEN, "guid", "token"]) expect(json).not.toContain(needle);
  });
});

// change: add-browser-editor-pane-tab (task 5.4) — `BrowserRelayInputMessage` is
// a union discriminated on `kind`; `resize` narrows to required numeric size.
describe("BrowserRelayInputMessage union", () => {
  const sizeOf = (m: BrowserRelayInputMessage): number | null => {
    switch (m.kind) {
      case "resize":
        return m.width * m.height;
      case "mouse":
      case "scroll":
        return m.x;
      default:
        return null;
    }
  };
  it("narrows by kind", () => {
    expect(sizeOf({ type: "browser_relay_input", instanceId: "i", tabId: 1, kind: "resize", width: 4, height: 5 })).toBe(20);
    expect(sizeOf({ type: "browser_relay_input", instanceId: "i", tabId: 1, kind: "key", key: "a" })).toBeNull();
  });
  it("rejects a resize without a size at compile time", () => {
    // @ts-expect-error resize requires width and height
    const bad: BrowserRelayInputMessage = { type: "browser_relay_input", instanceId: "i", tabId: 1, kind: "resize" };
    expect(bad.kind).toBe("resize");
  });
});

describe("browser_host_* message names (E32)", () => {
  it("name lists are disjoint and unique", () => {
    const c = new Set<string>(BROWSER_HOST_CLIENT_TYPES);
    const sv = new Set<string>(BROWSER_HOST_SERVER_TYPES);
    expect(c.size).toBe(BROWSER_HOST_CLIENT_TYPES.length);
    expect(sv.size).toBe(BROWSER_HOST_SERVER_TYPES.length);
    expect([...c].filter((t) => sv.has(t))).toEqual([]);
    for (const t of [...c, ...sv]) expect(t.startsWith("browser_host_")).toBe(true);
  });

  it("server→browser frames never carry a guid, token or private key field", () => {
    const sample: BrowserHostServerMessage[] = [
      { type: "browser_host_challenge", nonce: "n", serverId: "s" },
      { type: "browser_host_registered", hostId: "h" },
      { type: "browser_host_connect", requestId: "r", linkId: "l", instanceId: "i", profileDirectory: "Default", serverLabel: "x" },
      { type: "browser_host_connect_cancel", requestId: "r" },
      { type: "browser_host_relay_data", linkId: "l", data: "d" },
      { type: "browser_host_relay_close", linkId: "l", code: 1000 },
      { type: "browser_host_tee", linkId: "l", instanceId: "i", tabId: 1, on: true },
    ];
    for (const m of sample) {
      expect(Object.keys(m).filter((k) => /guid|token|privateKey/i.test(k))).toEqual([]);
    }
  });
});

// The scope/tier table replaces the former static core entries (E33): it must
// classify the same nine browser→server frames identically.
describe("BROWSER_PLUGIN_WS_SCOPES (E33)", () => {
  const byType = new Map(BROWSER_PLUGIN_WS_SCOPES.map((e) => [e.type, e]));

  it("declares exactly the plugin's browser→server frames, once each", () => {
    expect([...byType.keys()].sort()).toEqual(
      [...BROWSER_HOST_CLIENT_TYPES, "browser_relay_input", "browser_relay_subscribe", "browser_relay_unsubscribe"].sort(),
    );
    expect(byType.size).toBe(BROWSER_PLUGIN_WS_SCOPES.length);
  });

  it("every browser_host_* frame is non-session at operate tier", () => {
    for (const t of BROWSER_HOST_CLIENT_TYPES) expect(byType.get(t), t).toMatchObject({ scope: "non-session", tier: "operate" });
  });

  it("viewer subscribe/unsubscribe are observe + read; input is operate", () => {
    expect(byType.get("browser_relay_subscribe")).toMatchObject({ scope: "non-session", tier: "observe", access: "read" });
    expect(byType.get("browser_relay_unsubscribe")).toMatchObject({ scope: "non-session", tier: "observe", access: "read" });
    expect(byType.get("browser_relay_input")).toMatchObject({ scope: "non-session", tier: "operate" });
  });
});
