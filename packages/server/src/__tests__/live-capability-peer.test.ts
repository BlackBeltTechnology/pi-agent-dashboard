/**
 * Peer-bound capability identity (R3', D9): address normalisation, the per-peer network bucket, the peer term of re-mint reuse,
 * and the grant's absolute expiry.
 * See change: enable-remote-preview-origins-by-default (tasks 2.6, 2.7).
 */
import { describe, expect, it } from "vitest";
import { type CapabilityPrincipal, LiveCapabilityStore, normalizePeerIp, principalKeyOf } from "../live-server/live-capability.js";

const t3 = (port = 18600) => ({ tier: 3 as const, ancestors: ["http://10.0.0.5:8000"], fixed: { origin: `http://10.0.0.5:${port}`, originHost: `10.0.0.5:${port}`, poolPort: port } });

describe("normalizePeerIp", () => {
  it("maps IPv4-mapped IPv6 to dotted IPv4, drops a zone, lower-cases, and fails closed on absent input", () => {
    expect(normalizePeerIp("::ffff:192.168.1.20")).toBe("192.168.1.20");
    expect(normalizePeerIp("::FFFF:192.168.1.20")).toBe("192.168.1.20");
    expect(normalizePeerIp("192.168.1.20")).toBe("192.168.1.20");
    expect(normalizePeerIp("fe80::1%en0")).toBe("fe80::1");
    expect(normalizePeerIp("2001:DB8::1")).toBe("2001:db8::1");
    expect(normalizePeerIp("::ffff:not-an-ip")).toBe("::ffff:not-an-ip"); // only a dotted quad is unwrapped
    for (const bad of [undefined, null, "", "   "]) expect(normalizePeerIp(bad), String(bad)).toBeUndefined();
  });
});

describe("principalKeyOf", () => {
  it("a network principal is keyed per peer; a peerless one keeps the shared bucket; devices and sessions are unchanged", () => {
    expect(principalKeyOf({ kind: "network", peerIp: "10.0.0.7" })).toBe("network:10.0.0.7");
    expect(principalKeyOf({ kind: "network" })).toBe("network");
    expect(principalKeyOf({ kind: "device", deviceId: "d1", peerIp: "10.0.0.7" })).toBe("device:d1");
    expect(principalKeyOf({ kind: "session", sessionKey: "abc" })).toBe("session:abc");
    expect(principalKeyOf({ kind: "local" })).toBe("local");
  });
});

describe("findReusable peer term", () => {
  const device = (peerIp?: string): CapabilityPrincipal => ({ kind: "device", tier: "control", deviceId: "d1", ...(peerIp ? { peerIp } : {}) });
  it("a device re-mint from the SAME peer is reused; from another peer it is not (a fresh entry would be minted)", () => {
    const store = new LiveCapabilityStore();
    const opts = { preview: t3() };
    const first = store.mint("t1", device("10.0.0.20"), opts);
    expect(store.mint("t1", device("10.0.0.20"), opts)).toMatchObject({ reused: true, tokenId: first.tokenId });
    expect(store.findReusable("t1", device("10.0.0.30"), opts)).toBeNull();
    expect(store.findReusable("t1", device(), opts)).toBeNull();
    const other = store.mint("t1", device("10.0.0.30"), { preview: t3(18601) });
    expect(other.reused).toBe(false);
    expect(other.tokenId).not.toBe(first.tokenId);
    expect(store.size()).toBe(2);
  });
  it("network entries obey the same peer term; session entries have none", () => {
    const store = new LiveCapabilityStore();
    const n: CapabilityPrincipal = { kind: "network", peerIp: "10.0.0.20" };
    store.mint("t1", n, { preview: t3() });
    expect(store.findReusable("t1", { kind: "network", peerIp: "10.0.0.21" }, { preview: t3() })).toBeNull();
    expect(store.findReusable("t1", { kind: "network", peerIp: "10.0.0.20" }, { preview: t3() })).not.toBeNull();
    const s: CapabilityPrincipal = { kind: "session", tier: "control", sessionKey: "k1" };
    store.mint("t2", s, { preview: t3(18602) });
    expect(store.findReusable("t2", { ...s }, { preview: t3(18602) })).not.toBeNull();
  });
});

describe("grant expiry", () => {
  it("the grant carries the ABSOLUTE expiry (mintedAt + maxMs); touching never moves it", () => {
    let now = 5_000;
    const store = new LiveCapabilityStore({ now: () => now });
    const p: CapabilityPrincipal = { kind: "session", tier: "control", sessionKey: "k1" };
    const m = store.mint("t1", p, { kind: "static", preview: t3() });
    expect(store.findByPoolPort(18600)?.expiresAt).toBe(5_000 + 2 * 60 * 60_000);
    expect(m.expiresAt).toBe(5_000 + 2 * 60 * 60_000);
    now += 5 * 60_000;
    expect(store.touch(m.tokenId, principalKeyOf(p))).toBe(true);
    expect(store.findByPoolPort(18600)?.expiresAt).toBe(5_000 + 2 * 60 * 60_000);
    const port = store.mint("t2", p, { preview: t3(18601) });
    expect(store.findByPoolPort(18601)?.expiresAt).toBe(now + 12 * 60 * 60_000);
    expect(port.expiresAt).toBe(now + 12 * 60 * 60_000);
  });
});
