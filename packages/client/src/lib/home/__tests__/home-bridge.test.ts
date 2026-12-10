/**
 * Home-frame bridge dispatcher: source/envelope/schema/tier gating, verb dispatch,
 * asset confinement, rejection-log dedupe.
 * See change: add-welcome-tutorial (home-frame-bridge spec).
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createHomeBridge, type HomeBridgeHandlers, resetHomeBridgeLog } from "../home-bridge.js";

const DIR = "/home/u/proj";
const SELF = "L2hvbWUvdS9wcm9q";
const frame = { name: "frame" };
const stranger = { name: "stranger" };

const msg = (type: string, payload?: unknown, extra: Record<string, unknown> = {}) => ({ pi: "home", v: 1, type, payload, ...extra });

function setup(tier: "first-party" | "other" = "first-party") {
  const handlers: HomeBridgeHandlers = {
    onReady: vi.fn(),
    navigate: vi.fn(),
    openDialog: vi.fn(),
    spawn: vi.fn(),
    confirmSpawn: vi.fn(),
    applyRolePreset: vi.fn(),
    refreshShots: vi.fn(),
    fetchAsset: vi.fn(async () => ({ ok: true as const, buffer: new ArrayBuffer(4), contentType: "image/webp" })),
  };
  const post = vi.fn();
  const log = vi.fn();
  const bridge = createHomeBridge({ dir: DIR, selfEncodedCwd: SELF, tier, getFrameWindow: () => frame, post, handlers, log });
  const send = (data: unknown, source: unknown = frame) => bridge.handleMessage({ source, data });
  return { handlers, post, log, send };
}

beforeEach(() => resetHomeBridgeLog());

describe("gating", () => {
  it("ignores a valid envelope from another window (source-mismatch)", () => {
    const { handlers, send, log } = setup();
    send(msg("navigate", { to: "/settings/providers" }), stranger);
    expect(handlers.navigate).not.toHaveBeenCalled();
    expect(log).toHaveBeenCalledWith(DIR, "source-mismatch", expect.anything());
  });

  it("ignores messages when the frame window is gone", () => {
    const { handlers, post } = setup();
    const bridge = createHomeBridge({ dir: DIR, selfEncodedCwd: SELF, tier: "first-party", getFrameWindow: () => null, post, handlers, log: vi.fn() });
    bridge.handleMessage({ source: null, data: msg("ready") });
    expect(handlers.onReady).not.toHaveBeenCalled();
  });

  it("drops wrong pi / version / unknown verb / bad payload with distinct reasons", () => {
    const { handlers, send, log } = setup();
    send({ pi: "other", v: 1, type: "ready" });
    send({ pi: "home", v: 2, type: "ready" });
    send(msg("teleport", {}));
    send(msg("navigate", { to: 5 }));
    expect(handlers.onReady).not.toHaveBeenCalled();
    expect(log.mock.calls.map((c) => c[1])).toEqual(["bad-envelope", "bad-version", "unknown-verb", "bad-schema"]);
  });

  it("never replies to the frame on a rejection", () => {
    const { post, send } = setup();
    send(msg("navigate", { to: "/api/health" }));
    send({ pi: "home", v: 9, type: "ready" });
    expect(post).not.toHaveBeenCalled();
  });

  it("dedupes rejection logging per (dir, reason)", () => {
    const { send, log } = setup();
    send({ pi: "home", v: 2, type: "ready" });
    send({ pi: "home", v: 3, type: "ready" });
    send({ pi: "home", v: 2, type: "x" });
    expect(log).toHaveBeenCalledTimes(1);
    send(msg("teleport", {}));
    expect(log).toHaveBeenCalledTimes(2);
  });

  it("dedupes per directory across bridge instances (remount) but not across directories", () => {
    const a = setup();
    a.send({ pi: "home", v: 2, type: "ready" });
    const b = setup();
    b.send({ pi: "home", v: 2, type: "ready" });
    // Default logger is injected, so dedupe state is module-level: same (dir, reason) → logged once overall.
    expect(a.log).toHaveBeenCalledTimes(1);
    expect(b.log).toHaveBeenCalledTimes(0);
    const other = vi.fn();
    const bridge = createHomeBridge({
      dir: "/elsewhere",
      selfEncodedCwd: "x",
      tier: "other",
      getFrameWindow: () => frame,
      post: vi.fn(),
      handlers: setup().handlers,
      log: other,
    });
    bridge.handleMessage({ source: frame, data: { pi: "home", v: 2, type: "ready" } });
    expect(other).toHaveBeenCalledTimes(1);
  });
});

describe("ready", () => {
  it("fires onReady for both tiers", () => {
    for (const tier of ["first-party", "other"] as const) {
      const { handlers, send } = setup(tier);
      send(msg("ready"));
      expect(handlers.onReady).toHaveBeenCalledTimes(1);
    }
  });
});

describe("navigate", () => {
  it("navigates to an allowlisted route", () => {
    const { handlers, send } = setup();
    send(msg("navigate", { to: "/settings/providers" }));
    send(msg("navigate", { to: `/folder/${SELF}/kb` }));
    send(msg("navigate", { to: "/" }));
    expect(handlers.navigate).toHaveBeenNthCalledWith(1, "/settings/providers");
    expect(handlers.navigate).toHaveBeenNthCalledWith(2, `/folder/${SELF}/kb`);
    expect(handlers.navigate).toHaveBeenNthCalledWith(3, "/");
  });

  it("refuses routes outside the allowlist and logs bad-route", () => {
    const { handlers, send, log } = setup();
    send(msg("navigate", { to: "/session/abc" }));
    send(msg("navigate", { to: "/folder/b3RoZXI" }));
    send(msg("navigate", { to: "https://evil.example" }));
    expect(handlers.navigate).not.toHaveBeenCalled();
    expect(log).toHaveBeenCalledTimes(1);
    expect(log).toHaveBeenCalledWith(DIR, "bad-route", expect.anything());
  });

  it("is allowed for the other tier too", () => {
    const { handlers, send } = setup("other");
    send(msg("navigate", { to: "/settings" }));
    expect(handlers.navigate).toHaveBeenCalledWith("/settings");
  });
});

describe("openDialog / applyRolePreset / refreshShots (first-party only)", () => {
  it("first-party dispatches each", () => {
    const { handlers, send } = setup();
    send(msg("openDialog", { id: "pin" }));
    send(msg("applyRolePreset", { roles: { coding: "a/b" } }));
    send(msg("refreshShots"));
    expect(handlers.openDialog).toHaveBeenCalledWith("pin");
    expect(handlers.applyRolePreset).toHaveBeenCalledWith({ coding: "a/b" });
    expect(handlers.refreshShots).toHaveBeenCalledTimes(1);
    expect(handlers.refreshShots).toHaveBeenCalledWith(false);
  });

  it("refreshShots with {reset:true} dispatches a reset; a malformed payload is dropped", () => {
    const { handlers, send } = setup();
    send(msg("refreshShots", { reset: true }));
    expect(handlers.refreshShots).toHaveBeenLastCalledWith(true);
    send(msg("refreshShots", { reset: "yes" }));
    expect(handlers.refreshShots).toHaveBeenCalledTimes(1);
  });

  it("other tier is refused with verb-not-allowed", () => {
    const { handlers, send, log } = setup("other");
    send(msg("openDialog", { id: "providers-add" }));
    send(msg("applyRolePreset", { roles: { coding: "a/b" } }));
    send(msg("refreshShots"));
    expect(handlers.openDialog).not.toHaveBeenCalled();
    expect(handlers.applyRolePreset).not.toHaveBeenCalled();
    expect(handlers.refreshShots).not.toHaveBeenCalled();
    expect(log).toHaveBeenCalledTimes(1);
    expect(log).toHaveBeenCalledWith(DIR, "verb-not-allowed", expect.anything());
  });
});

describe("spawn", () => {
  it("first-party spawns directly, cwd defaulting to the marker dir", () => {
    const { handlers, send } = setup();
    send(msg("spawn", { prompt: "hello" }));
    send(msg("spawn", { prompt: "other", cwd: "/tmp/x" }));
    expect(handlers.spawn).toHaveBeenNthCalledWith(1, "hello", DIR);
    expect(handlers.spawn).toHaveBeenNthCalledWith(2, "other", "/tmp/x");
    expect(handlers.confirmSpawn).not.toHaveBeenCalled();
  });

  it("other tier asks for confirmation and never spawns directly", () => {
    const { handlers, send } = setup("other");
    send(msg("spawn", { prompt: "rm -rf" }));
    expect(handlers.spawn).not.toHaveBeenCalled();
    expect(handlers.confirmSpawn).toHaveBeenCalledWith({ prompt: "rm -rf", cwd: DIR });
  });

  it("other tier cannot redirect the spawn to another cwd", () => {
    const { handlers, send, log } = setup("other");
    send(msg("spawn", { prompt: "x", cwd: "/etc" }));
    expect(handlers.confirmSpawn).not.toHaveBeenCalled();
    expect(log).toHaveBeenCalledWith(DIR, "bad-cwd", expect.anything());
  });
});

describe("asset", () => {
  it("fetches and replies with a transferred ArrayBuffer under the request id", async () => {
    const { handlers, post, send } = setup();
    send(msg("asset", { path: "shots/a.webp" }, { id: "a1" }));
    await vi.waitFor(() => expect(post).toHaveBeenCalled());
    expect(handlers.fetchAsset).toHaveBeenCalledWith("shots/a.webp");
    const [m, transfer] = post.mock.calls[0];
    expect(m).toMatchObject({ type: "assetResult", id: "a1", payload: { ok: true, path: "shots/a.webp", contentType: "image/webp" } });
    expect(m.payload.buffer).toBeInstanceOf(ArrayBuffer);
    expect(transfer).toEqual([m.payload.buffer]);
  });

  it("works for the other tier", async () => {
    const { post, send } = setup("other");
    send(msg("asset", { path: "a.png" }, { id: "x" }));
    await vi.waitFor(() => expect(post).toHaveBeenCalled());
  });

  it("refuses traversal / absolute / scheme paths without issuing a request", () => {
    const { handlers, post, send, log } = setup();
    for (const path of ["../../.pi/agent/auth.json", "/etc/passwd", "a\\b", "%2e%2e/x", "https://x/y", "a/../b"]) {
      send(msg("asset", { path }, { id: "a" }));
    }
    expect(handlers.fetchAsset).not.toHaveBeenCalled();
    expect(post).not.toHaveBeenCalled();
    expect(log).toHaveBeenCalledTimes(1);
    expect(log).toHaveBeenCalledWith(DIR, "bad-path", expect.anything());
  });

  it("requires a request id to correlate the reply", () => {
    const { handlers, send, log } = setup();
    send(msg("asset", { path: "a.webp" }));
    expect(handlers.fetchAsset).not.toHaveBeenCalled();
    expect(log).toHaveBeenCalledWith(DIR, "bad-schema", expect.anything());
  });

  it("reports a failed fetch to the frame as assetResult ok:false", async () => {
    const { handlers, post, send } = setup();
    (handlers.fetchAsset as ReturnType<typeof vi.fn>).mockResolvedValueOnce({ ok: false, error: "not-found" });
    send(msg("asset", { path: "missing.webp" }, { id: "m" }));
    await vi.waitFor(() => expect(post).toHaveBeenCalled());
    expect(post.mock.calls[0][0]).toMatchObject({ type: "assetResult", id: "m", payload: { ok: false, error: "not-found" } });
    expect(post.mock.calls[0][1]).toBeUndefined();
  });

  it("enforces the size cap even if the fetcher did not", async () => {
    const { handlers, post, send } = setup();
    (handlers.fetchAsset as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
      ok: true,
      buffer: new ArrayBuffer(8 * 1024 * 1024 + 1),
      contentType: "image/webp",
    });
    send(msg("asset", { path: "big.webp" }, { id: "b" }));
    await vi.waitFor(() => expect(post).toHaveBeenCalled());
    expect(post.mock.calls[0][0].payload).toMatchObject({ ok: false, error: "too-large" });
  });

  it("a throwing fetcher becomes ok:false failed", async () => {
    const { handlers, post, send } = setup();
    (handlers.fetchAsset as ReturnType<typeof vi.fn>).mockRejectedValueOnce(new Error("net"));
    send(msg("asset", { path: "a.webp" }, { id: "t" }));
    await vi.waitFor(() => expect(post).toHaveBeenCalled());
    expect(post.mock.calls[0][0].payload).toMatchObject({ ok: false, error: "failed" });
  });
});
