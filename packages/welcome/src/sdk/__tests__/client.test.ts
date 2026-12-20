import type { HomeParentMessage } from "@blackbelt-technology/pi-dashboard-shared/home-bridge.js";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createHomeClient, getHomeClient, setHomeClient } from "../client";
import { mockStatus } from "../mock-bridge";
import type { WelcomeFrameMessage } from "../protocol";
import type { HomeTransport } from "../transport";

function fakeTransport() {
  const sent: WelcomeFrameMessage[] = [];
  const listeners = new Set<(m: HomeParentMessage) => void>();
  const transport: HomeTransport = {
    send: (m) => void sent.push(m),
    subscribe(l) {
      listeners.add(l);
      return () => listeners.delete(l);
    },
  };
  return { transport, sent, emit: (m: HomeParentMessage) => listeners.forEach((l) => l(m)), listeners };
}

afterEach(() => {
  setHomeClient(null);
  vi.useRealTimers();
});

describe("HomeClient", () => {
  it("sends ready on start and stores the latest theme / lang / status", () => {
    const { transport, sent, emit } = fakeTransport();
    const client = createHomeClient({ transport, initialLang: "hu" });
    expect(client.getState()).toEqual({ ready: false, theme: null, lang: "hu", status: null });
    client.start();
    expect(sent).toEqual([{ type: "ready" }]);

    const seen: unknown[] = [];
    client.subscribe(() => seen.push(client.getState()));
    emit({ type: "theme", payload: { mode: "light", name: "base", vars: { "--bg-primary": "#fff" } } });
    emit({ type: "lang", payload: { lang: "zh-CN" } });
    emit({ type: "status", payload: mockStatus(true) });
    const s = client.getState();
    expect(s.theme?.mode).toBe("light");
    expect(s.lang).toBe("zh-CN");
    expect(s.status?.features.remoteAccessSafe).toBe(true);
    expect(seen).toHaveLength(3);
  });

  it("sends each verb with its payload", () => {
    const { transport, sent } = fakeTransport();
    const client = createHomeClient({ transport });
    client.navigate("/settings");
    client.spawn("do it");
    client.spawn("do it", "/tmp/p");
    client.openDialog("pairing-qr");
    client.applyRolePreset({ coding: "a/b" });
    client.refreshShots();
    client.refreshShots({ reset: true });
    client.refreshShots({ reset: false });
    expect(sent).toEqual([
      { type: "navigate", payload: { to: "/settings" } },
      { type: "spawn", payload: { prompt: "do it" } },
      { type: "spawn", payload: { prompt: "do it", cwd: "/tmp/p" } },
      { type: "openDialog", payload: { id: "pairing-qr" } },
      { type: "applyRolePreset", payload: { roles: { coding: "a/b" } } },
      { type: "refreshShots" },
      { type: "refreshShots", payload: { reset: true } },
      { type: "refreshShots" },
    ]);
  });

  it("resolves an asset by request id and caches successes", async () => {
    const { transport, sent, emit } = fakeTransport();
    const client = createHomeClient({ transport });
    const p = client.fetchAsset("shots/en/dark/a.webp");
    const req = sent[0];
    expect(req?.type).toBe("asset");
    if (req?.type !== "asset" || !req.id) throw new Error("no asset request");
    const buffer = new Uint8Array([9]).buffer;
    emit({ type: "assetResult", id: req.id, payload: { ok: true, path: req.payload.path, contentType: "image/webp", buffer } });
    expect(await p).toEqual({ ok: true, contentType: "image/webp", buffer });
    await client.fetchAsset("shots/en/dark/a.webp");
    expect(sent).toHaveLength(1);
  });

  it("does not cache a failure and ignores unknown asset ids", async () => {
    const { transport, sent, emit } = fakeTransport();
    const client = createHomeClient({ transport });
    emit({ type: "assetResult", id: "nope", payload: { ok: false, path: "x", error: "failed" } });
    const p = client.fetchAsset("x.webp");
    const req = sent[0];
    if (req?.type !== "asset" || !req.id) throw new Error("no asset request");
    emit({ type: "assetResult", id: req.id, payload: { ok: false, path: "x.webp", error: "not-found" } });
    expect(await p).toEqual({ ok: false, error: "not-found" });
    void client.fetchAsset("x.webp");
    expect(sent).toHaveLength(2);
  });

  it("resolves failed when the parent never answers (it drops invalid paths silently)", async () => {
    vi.useFakeTimers();
    const { transport } = fakeTransport();
    const client = createHomeClient({ transport, assetTimeoutMs: 1000 });
    const p = client.fetchAsset("a.webp");
    await vi.advanceTimersByTimeAsync(1000);
    expect(await p).toEqual({ ok: false, error: "failed" });
  });

  it("dispose unsubscribes and fails pending assets", async () => {
    const { transport, listeners } = fakeTransport();
    const client = createHomeClient({ transport });
    const p = client.fetchAsset("a.webp");
    client.dispose();
    expect(await p).toEqual({ ok: false, error: "failed" });
    expect(listeners.size).toBe(0);
  });

  it("getHomeClient throws until a client is set", () => {
    expect(() => getHomeClient()).toThrow(/no active client/);
    const { transport } = fakeTransport();
    const client = createHomeClient({ transport });
    setHomeClient(client);
    expect(getHomeClient()).toBe(client);
  });
});
