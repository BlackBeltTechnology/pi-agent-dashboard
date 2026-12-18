/**
 * Home-frame bridge dispatcher: source/envelope/schema/tier gating, verb dispatch,
 * asset confinement, rejection-log dedupe.
 * See change: add-welcome-tutorial (home-frame-bridge spec).
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createHomeBridge, HOME_ASSET_MAX_IN_FLIGHT, HOME_ASSET_MAX_QUEUED, type HomeBridgeHandlers, resetHomeBridgeLog } from "../home-bridge.js";

const DIR = "/home/u/proj";
const SELF = "L2hvbWUvdS9wcm9q";
const ENTRIES = ["en/index.html", "hu/index.html"];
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
    refreshShots: vi.fn(),
    fetchAsset: vi.fn(async () => ({ ok: true as const, buffer: new ArrayBuffer(4), contentType: "image/webp" })),
  };
  const post = vi.fn();
  const log = vi.fn();
  const bridge = createHomeBridge({ dir: DIR, selfEncodedCwd: SELF, assetEntries: ENTRIES, tier, getFrameWindow: () => frame, post, handlers, log });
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
    const bridge = createHomeBridge({ dir: DIR, selfEncodedCwd: SELF, assetEntries: ENTRIES, tier: "first-party", getFrameWindow: () => null, post, handlers, log: vi.fn() });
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
      assetEntries: ENTRIES,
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

describe("openDialog / refreshShots (first-party only)", () => {
  it("first-party dispatches each", () => {
    const { handlers, send } = setup();
    send(msg("openDialog", { id: "pin" }));
    send(msg("refreshShots"));
    expect(handlers.openDialog).toHaveBeenCalledWith("pin");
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
    send(msg("refreshShots"));
    expect(handlers.openDialog).not.toHaveBeenCalled();
    expect(handlers.refreshShots).not.toHaveBeenCalled();
    expect(log).toHaveBeenCalledTimes(1);
    expect(log).toHaveBeenCalledWith(DIR, "verb-not-allowed", expect.anything());
  });
});

describe("applyRolePreset without a plugin handler (core branch deleted, P7)", () => {
  it("first-party frame: ignored as unknown-verb, logged once", () => {
    const { handlers, send, log } = setup();
    send(msg("applyRolePreset", { roles: { coding: "a/b" } }));
    send(msg("applyRolePreset", { roles: { coding: "a/b" } }));
    expect(handlers.navigate).not.toHaveBeenCalled();
    expect(log).toHaveBeenCalledTimes(1);
    expect(log).toHaveBeenCalledWith(DIR, "unknown-verb", "applyRolePreset");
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
    send(msg("asset", { path: "en/a.png" }, { id: "x" }));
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

  it.each([".env", ".git/config", ".pi/home.json", "node_modules/x/index.js", "package.json", "src/secret.ts", "zh-CN/index.html", "en/.env"])(
    "refuses %s (outside the entry subtree / shots, or a secrets-shaped path) without issuing a request",
    (path) => {
      for (const tier of ["first-party", "other"] as const) {
        resetHomeBridgeLog();
        const { handlers, post, send, log } = setup(tier);
        send(msg("asset", { path }, { id: "a" }));
        expect(handlers.fetchAsset, `${tier} ${path}`).not.toHaveBeenCalled();
        expect(post).not.toHaveBeenCalled();
        expect(log).toHaveBeenCalledWith(DIR, "bad-path", expect.anything());
      }
    },
  );

  it.each(["shots/en/light/x.webp", "en/chunks/a.js", "hu/img/b.png"])("accepts %s", async (path) => {
    const { handlers, post, send } = setup("other");
    send(msg("asset", { path }, { id: "ok" }));
    await vi.waitFor(() => expect(post).toHaveBeenCalled());
    expect(handlers.fetchAsset).toHaveBeenCalledWith(path);
  });

  it("requires a request id to correlate the reply", () => {
    const { handlers, send, log } = setup();
    send(msg("asset", { path: "en/a.webp" }));
    expect(handlers.fetchAsset).not.toHaveBeenCalled();
    expect(log).toHaveBeenCalledWith(DIR, "bad-schema", expect.anything());
  });

  it("reports a failed fetch to the frame as assetResult ok:false", async () => {
    const { handlers, post, send } = setup();
    (handlers.fetchAsset as ReturnType<typeof vi.fn>).mockResolvedValueOnce({ ok: false, error: "not-found" });
    send(msg("asset", { path: "en/missing.webp" }, { id: "m" }));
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
    send(msg("asset", { path: "en/big.webp" }, { id: "b" }));
    await vi.waitFor(() => expect(post).toHaveBeenCalled());
    expect(post.mock.calls[0][0].payload).toMatchObject({ ok: false, error: "too-large" });
  });

  it("a throwing fetcher becomes ok:false failed", async () => {
    const { handlers, post, send } = setup();
    (handlers.fetchAsset as ReturnType<typeof vi.fn>).mockRejectedValueOnce(new Error("net"));
    send(msg("asset", { path: "en/a.webp" }, { id: "t" }));
    await vi.waitFor(() => expect(post).toHaveBeenCalled());
    expect(post.mock.calls[0][0].payload).toMatchObject({ ok: false, error: "failed" });
  });
});


describe("asset request flood control", () => {
  function deferred() {
    let resolve!: (v: { ok: true; buffer: ArrayBuffer; contentType: string }) => void;
    const promise = new Promise<{ ok: true; buffer: ArrayBuffer; contentType: string }>((r) => {
      resolve = r;
    });
    return { promise, resolve };
  }
  const result = { ok: true as const, buffer: new ArrayBuffer(2), contentType: "image/webp" };

  function flood() {
    const s = setup("other");
    const pending: Array<ReturnType<typeof deferred>> = [];
    (s.handlers.fetchAsset as ReturnType<typeof vi.fn>).mockImplementation(() => {
      const d = deferred();
      pending.push(d);
      return d.promise;
    });
    const ask = (n: number) => s.send(msg("asset", { path: `en/${n}.png` }, { id: `a${n}` }));
    return { ...s, pending, ask };
  }

  it("caps concurrent fetches at HOME_ASSET_MAX_IN_FLIGHT and queues the rest FIFO", async () => {
    expect(HOME_ASSET_MAX_IN_FLIGHT).toBe(4);
    const { handlers, post, pending, ask } = flood();
    for (let i = 0; i < 10; i++) ask(i);
    expect(handlers.fetchAsset).toHaveBeenCalledTimes(HOME_ASSET_MAX_IN_FLIGHT);
    pending[0].resolve(result);
    await vi.waitFor(() => expect(handlers.fetchAsset).toHaveBeenCalledTimes(HOME_ASSET_MAX_IN_FLIGHT + 1));
    // FIFO: the 5th request (index 4) is the one that started.
    expect((handlers.fetchAsset as ReturnType<typeof vi.fn>).mock.calls[4][0]).toBe("en/4.png");
    expect(post.mock.calls.map((c) => c[0].id)).toEqual(["a0"]);
  });

  it("every queued request is eventually served, in order, and never more than 4 at once", async () => {
    const { handlers, post, pending, ask } = flood();
    const total = HOME_ASSET_MAX_IN_FLIGHT + 6;
    for (let i = 0; i < total; i++) ask(i);
    let served = 0;
    while (served < total) {
      await vi.waitFor(() => expect(pending.length).toBeGreaterThan(served));
      expect(pending.length - post.mock.calls.length).toBeLessThanOrEqual(HOME_ASSET_MAX_IN_FLIGHT);
      pending[served].resolve(result);
      served++;
      await vi.waitFor(() => expect(post).toHaveBeenCalledTimes(served));
    }
    expect(post.mock.calls.map((c) => c[0].id)).toEqual(Array.from({ length: total }, (_, i) => `a${i}`));
    expect(handlers.fetchAsset).toHaveBeenCalledTimes(total);
  });

  it("drops (and logs once) requests beyond the bounded queue", async () => {
    expect(HOME_ASSET_MAX_QUEUED).toBe(32);
    const { handlers, log, ask } = flood();
    const total = HOME_ASSET_MAX_IN_FLIGHT + HOME_ASSET_MAX_QUEUED + 5;
    for (let i = 0; i < total; i++) ask(i);
    expect(handlers.fetchAsset).toHaveBeenCalledTimes(HOME_ASSET_MAX_IN_FLIGHT);
    const drops = log.mock.calls.filter((c) => c[1] === "asset-queue-full");
    expect(drops).toHaveLength(1);
  });

  it("a failed fetch frees its slot", async () => {
    const { handlers, post, ask } = flood();
    (handlers.fetchAsset as ReturnType<typeof vi.fn>).mockRejectedValue(new Error("net"));
    for (let i = 0; i < HOME_ASSET_MAX_IN_FLIGHT * 3; i++) ask(i);
    await vi.waitFor(() => expect(post).toHaveBeenCalledTimes(HOME_ASSET_MAX_IN_FLIGHT * 3));
  });
});
