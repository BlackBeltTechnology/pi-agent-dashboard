/**
 * Trusted-networks site check (spec `trusted-networks`, "single admission list"): the tier-3 pool's network arm is an admission
 * site for the live trusted list. It reads `admissionTrustedNetworks()` PER REQUEST — the configured list in `legacy`, `[]` in
 * `pair` — through the one peer predicate `isTrustedSource`, exactly as `server.ts` wires it. No spec delta.
 * See change: enable-remote-preview-origins-by-default (tasks 6.2c; D9 §6-7).
  *
 * @structural-pin the pool's networkTrust must be built from the live admissionTrustedNetworks() via isTrustedSource in server.ts; a second trusted-list source would admit under pair mode
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { isTrustedSource } from "../auth/localhost-guard.js";
import { admissionTrustedNetworks, effectiveTrustMode, resetTrustModeForTests } from "../auth/trust-mode.js";
import { resetConfigSnapshot } from "../config-snapshot.js";
import type { CapabilityPrincipal } from "../live-server/live-capability.js";
import { createHarness, type Harness, refused, request } from "./preview-pool-harness.js";

describe("the pool network arm reads admissionTrustedNetworks() per request", () => {
  let home: string;
  let configPath: string;
  let origHome: string | undefined;
  let h: Harness | undefined;

  const seed = (cfg: unknown) => {
    fs.writeFileSync(configPath, JSON.stringify(cfg));
    resetConfigSnapshot();
    resetTrustModeForTests();
  };

  beforeEach(() => {
    home = fs.mkdtempSync(path.join(os.tmpdir(), "pi-pool-trust-"));
    fs.mkdirSync(path.join(home, ".pi", "dashboard"), { recursive: true });
    configPath = path.join(home, ".pi", "dashboard", "config.json");
    origHome = process.env.HOME;
    process.env.HOME = home;
    for (const m of ["log", "warn", "error"] as const) vi.spyOn(console, m).mockImplementation(() => {});
    resetConfigSnapshot();
    resetTrustModeForTests();
  });
  afterEach(async () => {
    await h?.close();
    h = undefined;
    vi.restoreAllMocks();
    if (origHome === undefined) delete process.env.HOME;
    else process.env.HOME = origHome;
    resetConfigSnapshot();
    resetTrustModeForTests();
    fs.rmSync(home, { recursive: true, force: true });
  });

  /** The pool's `networkTrust`, written exactly as `server.ts` wires it (`admissionList()` = `admissionTrustedNetworks(...)`). */
  const networkTrust = (peer: string, headers: Record<string, unknown>): boolean => isTrustedSource(peer, headers, admissionTrustedNetworks([]), undefined);

  it("`legacy` + a listed peer admits; the same request under `pair` (list = []) is refused, `k` untouched by the list, and the listener closes", async () => {
    // The test client connects from 127.0.0.1; the principal records that peer. (No `principalLive` here: the refusal must come from the list itself.)
    seed({ port: 8000, trustedNetworks: ["127.0.0.1"], network: { trustMode: "legacy", trustModeOrigin: "operator" } });
    expect(effectiveTrustMode().mode).toBe("legacy");
    expect(admissionTrustedNetworks()).toEqual(["127.0.0.1"]);
    h = await createHarness({ n: 3, pool: { networkTrust } });
    const p: CapabilityPrincipal = { kind: "network", peerIp: "127.0.0.1" };
    const m = await h.mint(p);
    if (!m.ok) throw new Error("mint");
    const first = await request(m.port, `/?k=${m.k}`);
    expect(first.status).toBe(302);
    const cookie = String(first.headers["set-cookie"]).split(";")[0];
    expect((await request(m.port, "/x", { cookie })).body).toBe("upstream-body");

    // flip to `pair` (the list is still configured, but a network match no longer authenticates anyone)
    seed({ port: 8000, trustedNetworks: ["127.0.0.1"], network: { trustMode: "pair", trustModeOrigin: "operator" } });
    expect(effectiveTrustMode().mode).toBe("pair");
    expect(admissionTrustedNetworks(["127.0.0.1"])).toEqual([]); // `pair` ignores even the boot fallback
    expect((await request(m.port, "/x", { cookie })).status).toBe(404);
    for (let i = 0; i < 100 && !(await refused(m.port)); i++) await new Promise((r) => setTimeout(r, 20));
    expect(await refused(m.port)).toBe(true);
    expect(h.logs.some((l) => l.includes("pool refuse") && l.includes("reason=network-untrusted"))).toBe(true);
  });

  it("the live list is re-read on EVERY request (a CIDR removed in `legacy` ends access on the next request, not at the next boot)", async () => {
    seed({ port: 8000, trustedNetworks: ["127.0.0.1"], network: { trustMode: "legacy", trustModeOrigin: "operator" } });
    h = await createHarness({ n: 3, pool: { networkTrust } });
    const m = await h.mint({ kind: "network", peerIp: "127.0.0.1" });
    if (!m.ok) throw new Error("mint");
    const cookie = String((await request(m.port, `/?k=${m.k}`)).headers["set-cookie"]).split(";")[0];
    for (let i = 0; i < 5; i++) expect((await request(m.port, "/x", { cookie })).status).toBe(200);
    seed({ port: 8000, trustedNetworks: ["10.0.0.0/8"], network: { trustMode: "legacy", trustModeOrigin: "operator" } });
    expect((await request(m.port, "/x", { cookie })).status).toBe(404);
  });

  it("wiring: server.ts builds the pool's `networkTrust` from `admissionList()` through `isTrustedSource`, and nothing else reads the raw list for it", () => {
    const src = fs.readFileSync(path.resolve(__dirname, "..", "server.ts"), "utf-8");
    expect(src).toMatch(/const admissionList = \(\) => admissionTrustedNetworks\(/);
    expect(src).toContain("const poolNetworkTrust = (peer: string, headers: Record<string, unknown>): boolean => isTrustedSource(peer, headers, admissionList(), localTrust);");
    const pool = src.slice(src.indexOf("previewPool = createPreviewPool({"), src.indexOf("proxyDeps: () => liveProxyDepsRef"));
    expect(pool).toContain("networkTrust: poolNetworkTrust,");
    expect(pool).toContain("principalLive: capabilityPrincipalLive,");
  });
});
