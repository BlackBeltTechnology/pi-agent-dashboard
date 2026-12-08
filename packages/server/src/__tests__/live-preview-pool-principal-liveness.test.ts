/**
 * Pool access ends when the minting principal is no longer live (R3', D9): revoke closes the listener and its sockets at once;
 * expiry / `legacy`→`pair` / removed network trust / an ended session end access on the next request; an idle upgraded socket
 * (no further request) dies at the next store sweep.
 * See change: enable-remote-preview-origins-by-default (D9; test-plan #RX1).
 *
 * @structural-pin the second onRevoked listener must sit after the LiveCapabilityStore is created in server.ts; a TDZ fault would be swallowed by emitRevoked and revoke would silently do nothing
 */
import fs from "node:fs";
import type net from "node:net";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import type { CapabilityPrincipal } from "../live-server/live-capability.js";
import { LiveCapabilityStore } from "../live-server/live-capability.js";
import { PairedDeviceRegistry } from "../pairing/paired-devices.js";
import { createHarness, type Harness, openUpgrade, refused, request, session, sessionKeyOf } from "./preview-pool-harness.js";

const cleanups: (() => Promise<void> | void)[] = [];
afterEach(async () => {
  for (const c of cleanups.splice(0).reverse()) await c();
});
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function until(cond: () => Promise<boolean> | boolean, ms = 2000): Promise<boolean> {
  for (const end = Date.now() + ms; Date.now() < end; await sleep(15)) if (await cond()) return true;
  return cond();
}
const closedWithin = (s: net.Socket, ms = 2000): Promise<boolean> => new Promise((r) => (s.destroyed ? r(true) : (s.once("close", () => r(true)), setTimeout(() => r(false), ms))));

const SWEEP_MS = 40;

async function rig() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pi-pool-live-"));
  const reg = new PairedDeviceRegistry(path.join(dir, "paired-devices.json"));
  const state = { legacy: true, trusted: true, sessions: new Set<string>() };
  // the server.ts `capabilityPrincipalLive`, minus passkeys
  const live = (p: CapabilityPrincipal): boolean => {
    if (p.identityExpiresAt !== undefined && p.identityExpiresAt <= Date.now()) return false;
    if (p.kind === "network") return state.legacy;
    if (p.kind === "device") return reg.isActive(p.deviceId);
    if (p.kind === "session") return !!p.sessionKey && state.sessions.has(p.sessionKey);
    return true;
  };
  const h: Harness = await createHarness({
    n: 8,
    store: { isPrincipalLive: live, sweepIntervalMs: SWEEP_MS },
    pool: { principalLive: live, networkTrust: () => state.trusted },
  });
  // registered AFTER the store exists, as in server.ts
  reg.onRevoked((id) => h.store.revokeByDevice(id));
  cleanups.push(async () => {
    await h.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });
  const dev = (label: string): CapabilityPrincipal => ({ kind: "device", tier: "control", deviceId: reg.add(label).device.id, peerIp: "127.0.0.1" });
  const net1: CapabilityPrincipal = { kind: "network", peerIp: "127.0.0.1" };
  /** Mint, take the pool cookie, and hold one open proxied WebSocket (+ prove the HTTP path works). */
  async function open(principal: CapabilityPrincipal, sessionCookie?: string, targetId = "t1") {
    const m = await h.mint(principal, targetId);
    if (!m.ok) throw new Error(`mint: ${m.reason}`);
    const first = await request(m.port, `/?k=${m.k}`, sessionCookie ? { cookie: `pi_dash_token=${sessionCookie}` } : {});
    const pc = ([] as string[]).concat(first.headers["set-cookie"] ?? [])[0]?.split(";")[0] ?? "";
    const cookie = sessionCookie ? `pi_dash_token=${sessionCookie}; ${pc}` : pc;
    expect((await request(m.port, "/x", { cookie })).body).toBe("upstream-body");
    const ws = await openUpgrade(m.port, cookie);
    return { port: m.port, cookie, ws };
  }
  return { h, reg, state, dev, net1, open };
}

describe("pool access ends with the principal (test-plan #RX1)", () => {
  it("RX1: revoking a device closes its listener and open WebSocket AT ONCE (no request needed); other principals stay up", async () => {
    const { h, reg, dev, net1, open } = await rig();
    const d = dev("phone");
    const a = await open(d);
    const other = await open(net1);
    expect(reg.revoke(d.deviceId as string)).toBe(true);
    expect(await refused(a.port)).toBe(true); // synchronous with the revoke: no sweep, no request
    expect(await closedWithin(a.ws, 500)).toBe(true);
    expect(h.deleted).toContain("revoked");
    expect((await request(other.port, "/x", { cookie: other.cookie })).status).toBe(200);
    other.ws.destroy();
  });

  it("RX1: an EXPIRED (not revoked) device: the next request is 404 and the listener closes; with a socket open and no request, the sweep closes it", async () => {
    const { h, reg, dev, open } = await rig();
    const expire = (id: string) => {
      const row = (reg as unknown as { devices: { id: string; pairedAt?: number; expiresAt?: number }[] }).devices.find((r) => r.id === id);
      if (!row) throw new Error("no row");
      row.pairedAt = Date.now() - 10_000;
      row.expiresAt = Date.now() - 1_000;
    };
    const d1 = dev("tablet");
    const withRequest = await open(d1);
    expire(d1.deviceId as string);
    expect(reg.isActive(d1.deviceId)).toBe(false);
    expect((await request(withRequest.port, "/x", { cookie: withRequest.cookie })).status).toBe(404);
    expect(await until(async () => refused(withRequest.port))).toBe(true);
    expect(await closedWithin(withRequest.ws, 500)).toBe(true);
    expect(h.logs.some((l) => l.includes("pool refuse") && l.includes("reason=principal-revoked"))).toBe(true);

    const d2 = dev("laptop");
    const idle = await open(d2);
    expire(d2.deviceId as string);
    // no request: only the store sweep can notice. One sweep interval (plus slack), never waiting for capability expiry.
    expect(await closedWithin(idle.ws, SWEEP_MS * 12)).toBe(true);
    expect(await refused(idle.port)).toBe(true);
  });

  it("RX1: legacy → pair ends a network principal's listener (next request / next sweep); a device in the same pool is untouched", async () => {
    const { state, dev, net1, open, h } = await rig();
    const asked = await open(net1);
    const idle = await open({ ...net1 }, undefined, "t2");
    const d = await open(dev("kept"));
    state.legacy = false;
    expect((await request(asked.port, "/x", { cookie: asked.cookie })).status).toBe(404);
    expect(await until(async () => refused(asked.port))).toBe(true);
    expect(await closedWithin(idle.ws, SWEEP_MS * 12)).toBe(true); // no request: swept
    expect((await request(d.port, "/x", { cookie: d.cookie })).status).toBe(200);
    expect(h.logs.some((l) => l.includes("reason=principal-revoked"))).toBe(true);
    d.ws.destroy();
  });

  it("RX1: the trusted list losing the peer: the next request is 404 with `network-untrusted` and the listener closes", async () => {
    const { state, net1, open, h } = await rig();
    const a = await open(net1);
    state.trusted = false;
    expect((await request(a.port, "/x", { cookie: a.cookie })).status).toBe(404);
    expect(await until(async () => refused(a.port))).toBe(true);
    expect(h.logs.filter((l) => l.includes("pool refuse") && l.includes("reason=network-untrusted"))).toHaveLength(1);
  });

  it("RX1: an ended session (or an expired identity) ends a SESSION listener on the next request and at the sweep", async () => {
    const { h, state, open } = await rig();
    const s1 = session("s-one");
    const s2 = session("s-two");
    const s3: CapabilityPrincipal = { ...session("s-three"), identityExpiresAt: Date.now() + 60_000 };
    for (const p of [s1, s2, s3]) state.sessions.add(p.sessionKey as string);
    const a = await open(s1, "s-one");
    const b = await open(s2, "s-two");
    const c = await open(s3, "s-three");
    state.sessions.delete(sessionKeyOf("s-one"));
    expect((await request(a.port, "/x", { cookie: a.cookie })).status).toBe(404);
    expect(await until(async () => refused(a.port))).toBe(true);
    state.sessions.delete(sessionKeyOf("s-two"));
    expect(await closedWithin(b.ws, SWEEP_MS * 12)).toBe(true); // idle socket, swept
    s3.identityExpiresAt = Date.now() - 1; // the identity lapses (the store holds the same object)
    expect(await closedWithin(c.ws, SWEEP_MS * 12)).toBe(true);
    expect(h.pool.heldPorts()).toEqual([]);
  });

  it("RX1: a device revoked BEFORE the store / listener exists neither throws nor lingers: the entry it would own is swept, and the wiring registers AFTER the store", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pi-pool-live-"));
    cleanups.push(() => fs.rmSync(dir, { recursive: true, force: true }));
    const reg = new PairedDeviceRegistry(path.join(dir, "paired-devices.json"));
    const { device } = reg.add("early");
    expect(() => reg.revoke(device.id)).not.toThrow(); // no listener registered yet: nothing to call, nothing to break
    const live = (p: CapabilityPrincipal): boolean => (p.kind === "device" ? reg.isActive(p.deviceId) : true);
    const h = await createHarness({ n: 3, store: { isPrincipalLive: live, sweepIntervalMs: SWEEP_MS }, pool: { principalLive: live } });
    cleanups.push(() => h.close());
    reg.onRevoked((id) => h.store.revokeByDevice(id));
    const m = await h.mint({ kind: "device", tier: "control", deviceId: device.id, peerIp: "127.0.0.1" }); // a stale mint that raced the revoke
    if (!m.ok) throw new Error("mint");
    expect(await until(async () => refused(m.port), SWEEP_MS * 12)).toBe(true);

    // the real wiring: the second `onRevoked` listener sits after `new LiveCapabilityStore(` in server.ts (a fault before it would be swallowed)
    const server = fs.readFileSync(path.join(__dirname, "..", "server.ts"), "utf8");
    const store = server.indexOf("const liveCapabilities = new LiveCapabilityStore(");
    const wired = server.indexOf("pairedDeviceRegistry.onRevoked((deviceId) => liveCapabilities.revokeByDevice(deviceId))");
    expect(store).toBeGreaterThan(0);
    expect(wired).toBeGreaterThan(store);
  });

  it("RX1: the store sweep re-checks liveness for tier-3 entries only, once per entry per pass", async () => {
    const now = 1_000_000;
    const calls: string[] = [];
    const store = new LiveCapabilityStore({ now: () => now, isPrincipalLive: (p) => (calls.push(p.deviceId ?? p.kind), true), sweepIntervalMs: 60_000 });
    const d: CapabilityPrincipal = { kind: "device", tier: "control", deviceId: "d-a", peerIp: "10.0.0.1" };
    store.mint("t1", d, { preview: { tier: 3, ancestors: [], fixed: { origin: "http://10.0.0.5:18600", originHost: "10.0.0.5:18600", poolPort: 18600 } } });
    store.mint("t2", d, { preview: { tier: 4, ancestors: [], buildOrigin: (l) => ({ origin: `http://${l}.x`, originHost: `${l}.x` }) } });
    store.mint("t3", d); // legacy
    calls.length = 0;
    (store as unknown as { sweep(n: number): void }).sweep(now);
    expect(calls).toEqual(["d-a"]); // the tier-3 entry only
    store.close();
  });
});
