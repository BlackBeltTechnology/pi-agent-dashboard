/**
 * Consolidated tunnel satellite tests (merged from 9 files).
 */
import { readConfigRedacted, writeConfigPartial } from "../config-api.js";
import { PairedDeviceRegistry } from "../pairing/paired-devices.js";
import { PairingManager } from "../pairing/pairing.js";
import { checkFunnelGates, type CmdResult, type CmdRunner, deriveEndpoints, isBackendRunning, parseServeEnableUrl, parseTailscaleAuthUrl, TailscaleProvider } from "../tunnel-providers/tailscale.js";
import { deriveMeshEndpoint, isNetworkAuthorized, parseAssignedIpv4, ZeroTierProvider } from "../tunnel-providers/zerotier.js";
import { BlockEventBuffer } from "../tunnel/tunnel-block-events.js";
import { type ChildProviderSpec, ChildTunnelRuntime, extractTunnelError } from "../tunnel/tunnel-core.js";
import { collectEndpoints, liveReadinessEndpoints, localEndpoints, manualEndpoints, toReachableUrlStrings } from "../tunnel/tunnel-endpoints.js";
import { ENROLL_STEPS, type EnrollRunner, isEnrollStepWhitelisted, runEnrollStep } from "../tunnel/tunnel-enroll.js";
import { _resetForTest, _runTickForTest, getTunnelWatchdogStatus, probeTunnel, startTunnelWatchdog, stopTunnelWatchdog } from "../tunnel/tunnel-watchdog.js";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

describe("tunnel-block-events", () => {
describe("block-event buffer — anti-poisoning (7.1)", () => {
  it("records a refused IP and surfaces it", () => {
    const b = new BlockEventBuffer();
    b.record("192.168.1.50", { proxied: false });
    const list = b.list();
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ ip: "192.168.1.50", count: 1, trustable: true });
  });

  it("dedupes by IP (a flood coalesces, does not multiply entries)", () => {
    const b = new BlockEventBuffer();
    for (let i = 0; i < 100; i++) b.record("192.168.1.50", { proxied: false });
    expect(b.list()).toHaveLength(1);
    expect(b.list()[0].count).toBe(100);
  });

  it("caps distinct IPs so a spoofed flood cannot grow unbounded", () => {
    const b = new BlockEventBuffer(10);
    for (let i = 0; i < 500; i++) b.record(`10.0.0.${i}`, { proxied: false });
    expect(b.list().length).toBeLessThanOrEqual(10);
  });

  it("marks loopback + proxy-terminated peers non-trustable (never-trust-loopback)", () => {
    const b = new BlockEventBuffer();
    b.record("127.0.0.1", { proxied: false });
    b.record("100.64.0.9", { proxied: true }); // tunnel/proxy hop
    const byIp = Object.fromEntries(b.list().map((e) => [e.ip, e.trustable]));
    expect(byIp["127.0.0.1"]).toBe(false);
    expect(byIp["100.64.0.9"]).toBe(false);
  });

  it("a proxied hit never upgrades a genuine IP to trustable", () => {
    const b = new BlockEventBuffer();
    b.record("203.0.113.7", { proxied: true });
    expect(b.list()[0].trustable).toBe(false);
    b.record("203.0.113.7", { proxied: false }); // later genuine hit
    expect(b.list()[0].trustable).toBe(true);
  });
});

describe("endpoint enumeration (6.1)", () => {
  it("manual publicBaseUrls tagged public; tls from scheme only", () => {
    const eps = manualEndpoints(["https://me.example", "http://plain.example", "  "]);
    expect(eps).toEqual([
      { kind: "public", url: "https://me.example", tls: true },
      { kind: "public", url: "http://plain.example", tls: false },
    ]);
  });

  it("local endpoints include loopback + LAN, all no-TLS", () => {
    const eps = localEndpoints(8000, {
      lo0: [{ address: "127.0.0.1", family: "IPv4", internal: true } as any],
      en0: [{ address: "192.168.1.20", family: "IPv4", internal: false } as any],
    });
    expect(eps.some((e) => e.kind === "local" && e.url === "http://localhost:8000")).toBe(true);
    expect(eps.some((e) => e.kind === "lan" && e.url === "http://192.168.1.20:8000")).toBe(true);
    expect(eps.every((e) => e.tls === false)).toBe(true);
  });

  it("collects all sources incl. a hand-added URL, deduped", () => {
    const eps = collectEndpoints({
      providerEndpoints: [{ kind: "public", url: "https://x.share.zrok.io", tls: true }],
      publicBaseUrls: ["https://my-proxy.example"],
      port: 8000,
      includeLocal: false,
    });
    expect(eps.map((e) => e.url)).toContain("https://my-proxy.example");
    expect(eps.map((e) => e.url)).toContain("https://x.share.zrok.io");
  });
});
});

describe("tunnel-config-redaction", () => {
function configFile(): string {
  return path.join(os.homedir(), ".pi", "dashboard", "config.json");
}

beforeEach(() => {
  try { fs.unlinkSync(configFile()); } catch { /* fresh */ }
});

describe("tunnel provider-secret redaction (doubt-review fix, supports 6.5)", () => {
  it("GET /api/config never serves provider secrets in clear", () => {
    writeConfigPartial({
      tunnel: { enabled: true, provider: "ngrok", mode: "public", ngrok: { authtoken: "2secretTOKEN0123456789" } },
    });
    const redacted = readConfigRedacted();
    expect(redacted.tunnel.ngrok?.authtoken).toBe("***");
  });

  it("a PUT echoing the redacted secret preserves the real value on disk", () => {
    writeConfigPartial({ tunnel: { enabled: true, provider: "tailscale", mode: "private", tailscale: { authKey: "tskey-auth-REAL123" } } });
    // Client reads redacted config and PUTs it back unchanged.
    writeConfigPartial({ tunnel: { enabled: true, provider: "tailscale", mode: "private", tailscale: { authKey: "***" } } });
    const raw = JSON.parse(fs.readFileSync(configFile(), "utf-8"));
    expect(raw.tunnel.tailscale.authKey).toBe("tskey-auth-REAL123");
  });

  // support-zrok-v2 (X7): reservedName + persistent are not secrets but MUST
  // survive a partial write that does not touch the zrok sub-config.
  it("X7: zrok.reservedName + persistent survive a partial write toggling tunnel.enabled", () => {
    writeConfigPartial({
      tunnel: { enabled: true, provider: "zrok", mode: "public", zrok: { reservedName: "pi-dash-abcd1234", persistent: true } },
    });
    writeConfigPartial({ tunnel: { enabled: false } });
    const raw = JSON.parse(fs.readFileSync(configFile(), "utf-8"));
    expect(raw.tunnel.enabled).toBe(false);
    expect(raw.tunnel.zrok.reservedName).toBe("pi-dash-abcd1234");
    expect(raw.tunnel.zrok.persistent).toBe(true);
  });
});

describe("manual http endpoint never enters the pairing payload (6.5)", () => {
  it("a hand-added http:// publicBaseUrl is dropped by the read-time gate", () => {
    const endpoints = collectEndpoints({
      publicBaseUrls: ["http://myserver.lan:8000", "https://secure.example"],
      port: 8000,
      includeLocal: false,
    });
    const urls = toReachableUrlStrings(endpoints);
    expect(urls).toContain("http://myserver.lan:8000"); // present in the flat source
    const mgr = new PairingManager({
      registry: new PairedDeviceRegistry(path.join(os.tmpdir(), `pair-${Date.now()}.json`)),
      getFingerprint: () => "sha256:fp",
      getReachableUrls: () => urls,
    });
    const payload = mgr.createPayload();
    // ...but the gate drops it — only the https endpoint survives into urls[].
    expect(payload!.urls).toEqual(["https://secure.example"]);
    expect(payload!.urls.some((u) => u.startsWith("http://"))).toBe(false);
  });
});

describe("manual tunnel settings are unchanged (AX19 guard: no new server rule)", () => {
  it("AX19: tunnel.enabled true written by hand with no sign-in configured is stored as-is", () => {
    // No `auth` block at all: the server adds no "sign-in first" rule; only the UI preset waits for sign-in.
    writeConfigPartial({ tunnel: { enabled: true, provider: "zrok", mode: "public" } });
    const raw = JSON.parse(fs.readFileSync(configFile(), "utf-8"));
    expect(raw.tunnel.enabled).toBe(true);
    expect(raw.auth?.providers ?? {}).toEqual({});
    expect(readConfigRedacted().tunnel.enabled).toBe(true);
  });
});
});

describe("tunnel-core-executor", () => {
/**
 * Promise-handling guards for `ChildTunnelRuntime` — see change:
 * cleanup-client-plugin-promises (test-plan #E1, #E3).
 *
 * Harness glue mirrors `packages/server/src/__tests__/tunnel.test.ts`.
 */

function makeSpec(overrides: Partial<ChildProviderSpec> = {}): ChildProviderSpec {
  return {
    id: "zrok",
    pidFileName: "test-tunnel.pid",
    getBinary: () => "/bin/false",
    detectBinary: () => true,
    isEnrolled: () => true,
    buildArgs: () => [],
    urlRegex: /https:\/\/\S+/,
    processMarker: "test-tunnel",
    endpointMarker: (port: number) => String(port),
    toEndpoints: (url: string) => [{ kind: "public", url }] as never,
    ...overrides,
  } as ChildProviderSpec;
}

describe("E1: a throw inside the createInner executor settles the outer promise", () => {
  it("settles (rejects or resolves null) instead of hanging forever", async () => {
    const boom = new Error("detectBinary exploded");
    const runtime = new ChildTunnelRuntime(
      makeSpec({
        detectBinary: () => {
          throw boom;
        },
      }),
    );

    // Before the fix, the throw is swallowed by the async executor and the
    // outer promise neither resolves nor rejects — this races the deadline.
    //
    // The injected error must REJECT, not resolve `null`: a `null` resolution is
    // indistinguishable from the legitimate "no binary / not enrolled" paths, so
    // accepting it would let a future regression that swallows the throw pass.
    // A hang fails as the case `testTimeout`, not as a deadline of its own.
    await expect(runtime.createTunnel(8000)).rejects.toBe(boom);
  });

  it("a rejection from an awaited step in the executor propagates out", async () => {
    const boom = new Error("reserve exploded");
    const runtime = new ChildTunnelRuntime(
      makeSpec({
        reserve: () => Promise.reject(boom),
      }),
    );

    await expect(runtime.createTunnel(8001)).rejects.toBe(boom);
  });
});

describe("E3: the `pendingCreate` narrowing preserves inflight dedupe", () => {
  it("two concurrent createTunnel calls invoke createInner exactly once", async () => {
    const detectBinary = vi.fn(() => false); // resolves null on the first executor step
    const runtime = new ChildTunnelRuntime(makeSpec({ detectBinary }));

    const [a, b] = await Promise.all([runtime.createTunnel(8002), runtime.createTunnel(8002)]);

    expect(detectBinary).toHaveBeenCalledTimes(1);
    expect(a).toBeNull();
    expect(b).toBeNull();
  });
});
});

describe("tunnel-endpoints-live", () => {
const MAGIC = { kind: "magicdns" as const, url: "http://box.tail1.ts.net:8000", tls: false };
const MESH = { kind: "mesh" as const, url: "http://100.97.246.31:8000", tls: false };
const ZROK = { kind: "public" as const, url: "https://abc.shares.zrok.io", tls: true };

describe("liveReadinessEndpoints — domain URLs from every connected provider", () => {
  it("takes endpoints of connected providers only, dropping url-less liveness markers", () => {
    const eps = liveReadinessEndpoints([
      { provider: "tailscale", state: "connected", endpoints: [MAGIC, MESH, { kind: "magicdns", url: "", tls: false }] },
      { provider: "zrok", state: "connected", endpoints: [ZROK] },
      { provider: "ngrok", state: "disconnected", endpoints: [{ kind: "public", url: "https://stale.ngrok.app", tls: true }] },
    ]);
    expect(eps.map((e) => e.url)).toEqual([MAGIC.url, MESH.url, ZROK.url]);
  });

  it("feeds collectEndpoints so the QR list carries the MagicDNS name, deduped against LAN", () => {
    const all = collectEndpoints({
      providerEndpoints: liveReadinessEndpoints([{ provider: "tailscale", state: "connected", endpoints: [MAGIC, MESH] }]),
      port: 8000,
      includeLocal: false,
    });
    expect(all.map((e) => e.url)).toEqual([MAGIC.url, MESH.url]);
  });
});
});

describe("tunnel-enroll", () => {
const okRunner: EnrollRunner = async () => ({ ok: true, value: true });

describe("enroll executor — security boundary (6.2/6.3)", () => {
  it("rejects an unknown (provider, step) WITHOUT spawning", async () => {
    const run = vi.fn(okRunner);
    const r = await runEnrollStep("zerotier", "auth-token" as any, "whatever", run);
    expect(r).toMatchObject({ ok: false, reason: "unknown-step" });
    expect(run).not.toHaveBeenCalled();
  });

  it("rejects an invalid parameter WITHOUT spawning", async () => {
    const run = vi.fn(okRunner);
    // ngrok token with a shell metacharacter must fail the strict allow-list.
    const r = await runEnrollStep("ngrok", "auth-token", "abc & calc.exe", run);
    expect(r).toMatchObject({ ok: false, reason: "invalid-param" });
    expect(run).not.toHaveBeenCalled();
  });

  it("rejects cmd.exe metacharacters for every provider (no breakout)", async () => {
    const run = vi.fn(okRunner);
    const hostile = 'x" & calc | echo ^%PATH%^ > z';
    for (const [provider, steps] of Object.entries(ENROLL_STEPS)) {
      for (const step of steps) {
        const r = await runEnrollStep(provider as any, step, hostile, run);
        expect(r.ok).toBe(false);
      }
    }
    expect(run).not.toHaveBeenCalled();
  });

  it("accepts a well-formed token and passes it as a single argv element", async () => {
    const seen: { binary: string; args: string[] } = { binary: "", args: [] };
    const run: EnrollRunner = async (binary, args) => { seen.binary = binary; seen.args = args; return { ok: true, value: true }; };
    const tok = "2abcDEF_012345678901234567890";
    const r = await runEnrollStep("ngrok", "auth-token", tok, run);
    expect(r.ok).toBe(true);
    expect(seen.binary).toBe("ngrok");
    expect(seen.args).toEqual(["config", "add-authtoken", tok]);
    // token is one element, not interpolated into a command string
    expect(seen.args.filter((a) => a === tok)).toHaveLength(1);
  });

  it("validates each provider's token shape", async () => {
    expect((await runEnrollStep("tailscale", "auth-token", "tskey-auth-abc123DEF", okRunner)).ok).toBe(true);
    expect((await runEnrollStep("tailscale", "auth-token", "not-a-tskey", okRunner)).ok).toBe(false);
    expect((await runEnrollStep("zerotier", "activate", "8056c2e21c000001", okRunner)).ok).toBe(true);
    expect((await runEnrollStep("zerotier", "activate", "ZZZZ", okRunner)).ok).toBe(false);
  });

  it("redacts the secret from error output (never leaks the token)", async () => {
    const tok = "2abcDEF_012345678901234567890";
    const run: EnrollRunner = async () => ({ ok: false, error: { kind: "exit", code: 1, signal: null, stdout: "", stderr: `bad token ${tok} rejected` } });
    const r = await runEnrollStep("ngrok", "auth-token", tok, run);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.message).not.toContain(tok);
  });

  it("install is not a whitelisted server-side step (copy-paste only)", () => {
    expect(isEnrollStepWhitelisted("ngrok", "install")).toBe(false);
    expect(isEnrollStepWhitelisted("ngrok", "auth-token")).toBe(true);
  });
});

// ── support-zrok-v2: headless enroll + v2 token length (3.1/3.2, E6/E7/E8) ──
describe("zrok v2 headless enrollment", () => {
  it("3.1: enable recipe appends --headless, token stays argv-only", async () => {
    const seen: { binary: string; args: string[] } = { binary: "", args: [] };
    const run: EnrollRunner = async (binary, args) => {
      seen.binary = binary;
      seen.args = args;
      return { ok: true, value: true };
    };
    const tok = "RX1EuRvs9H8s";
    const r = await runEnrollStep("zrok", "auth-token", tok, run);
    expect(r.ok).toBe(true);
    expect(seen.args).toEqual(["enable", tok, "--headless"]);
    // token is exactly one argv element (never interpolated)
    expect(seen.args.filter((a) => a === tok)).toHaveLength(1);
    // binary resolves to a zrok/zrok2 name
    expect(seen.binary).toMatch(/zrok2?$/);
  });

  it("E6: accepts a real 12-char v2 token", async () => {
    const run = vi.fn(okRunner);
    expect((await runEnrollStep("zrok", "auth-token", "RX1EuRvs9H8s", run)).ok).toBe(true);
    expect(run).toHaveBeenCalledOnce();
  });

  it("E7: rejects a 7-char token (below the new min 8) WITHOUT spawning", async () => {
    const run = vi.fn(okRunner);
    const r = await runEnrollStep("zrok", "auth-token", "abc1234", run);
    expect(r).toMatchObject({ ok: false, reason: "invalid-param" });
    expect(run).not.toHaveBeenCalled();
  });

  it("E8: rejects an over-200-char token AND a `&`-bearing token", async () => {
    const run = vi.fn(okRunner);
    expect((await runEnrollStep("zrok", "auth-token", "a".repeat(201), run)).ok).toBe(false);
    expect((await runEnrollStep("zrok", "auth-token", "abc & calc.exe", run)).ok).toBe(false);
    expect(run).not.toHaveBeenCalled();
  });
});
});

describe("tunnel-error-extract", () => {
describe("extractTunnelError — the real CLI error instead of 'Failed to create tunnel'", () => {
  it("compacts a zrok API error to status + code + message", () => {
    expect(
      extractTunnelError('[ERROR]: unable to create share (unable to create share: [POST /share][500] shareInternalServerError "")'),
    ).toBe("POST /share 500 shareInternalServerError");
    expect(
      extractTunnelError(`[ERROR]: unable to create share (unable to create share: [POST /share][409] shareConflict "name 'x' in namespace 'public' is already in use by another share")`),
    ).toBe("POST /share 409 shareConflict: name 'x' in namespace 'public' is already in use by another share");
  });

  it("falls back to the last [ERROR] line, trimmed", () => {
    expect(extractTunnelError("noise\n[ERROR]: environment not enabled\n")).toBe("environment not enabled");
  });

  it("returns null when the output carries no error", () => {
    expect(extractTunnelError("starting...\n")).toBeNull();
  });

  it("caps runaway output", () => {
    expect(extractTunnelError(`[ERROR]: ${"x".repeat(500)}`)!.length).toBeLessThanOrEqual(200);
  });
});
});

describe("tunnel-tailscale", () => {
const STATUS = {
  BackendState: "Running",
  Self: { DNSName: "dev-box.tail1234.ts.net.", TailscaleIPs: ["100.101.22.7", "fd7a:1::1"] },
};

/** A runner that dispatches canned results by the first two args. */
function runnerFor(map: Record<string, CmdResult>): CmdRunner {
  return (args) => map[args.slice(0, 2).join(" ")] ?? map[args[0]] ?? { code: 0, stdout: "", stderr: "" };
}

describe("tailscale pure helpers", () => {
  it("parseTailscaleAuthUrl extracts the login URL (4.2)", () => {
    const out = "\nTo authenticate, visit:\n\n\thttps://login.tailscale.com/a/abc123def\n\n";
    expect(parseTailscaleAuthUrl(out)).toBe("https://login.tailscale.com/a/abc123def");
    expect(parseTailscaleAuthUrl("no url here")).toBeNull();
  });

  it("isBackendRunning reflects login state", () => {
    expect(isBackendRunning(STATUS)).toBe(true);
    expect(isBackendRunning({ BackendState: "NeedsLogin" })).toBe(false);
  });

  it("checkFunnelGates blocks on ACL/cert errors (4.3)", () => {
    const blocked: CmdResult = { code: 1, stdout: "", stderr: "Funnel is not enabled: node attribute missing" };
    const gates = checkFunnelGates(STATUS, blocked);
    expect(gates.find((g) => g.name === "funnel-acl")?.ok).toBe(false);
    const ok: CmdResult = { code: 0, stdout: "https://dev-box.tail1234.ts.net (Funnel on)", stderr: "" };
    expect(checkFunnelGates(STATUS, ok).every((g) => g.ok)).toBe(true);
  });

  it("deriveEndpoints emits magicdns + mesh kinds (4.4)", () => {
    const pub = deriveEndpoints(STATUS, {}, 8000, "public");
    expect(pub.map((e) => e.kind).sort()).toEqual(["magicdns", "mesh"]);
    const magic = pub.find((e) => e.kind === "magicdns")!;
    expect(magic).toMatchObject({ url: "https://dev-box.tail1234.ts.net", tls: true });
    const mesh = pub.find((e) => e.kind === "mesh")!;
    expect(mesh).toMatchObject({ url: "http://100.101.22.7:8000", tls: false });
  });

  it("private serve magicdns is no-TLS http unless a cert/443 handler exists", () => {
    const noCert = deriveEndpoints(STATUS, {}, 8000, "private");
    expect(noCert.find((e) => e.kind === "magicdns")).toMatchObject({ tls: false, url: "http://dev-box.tail1234.ts.net:8000" });
    const withCert = deriveEndpoints(STATUS, { Web: { "dev-box.tail1234.ts.net:443": {} } }, 8000, "private");
    expect(withCert.find((e) => e.kind === "magicdns")).toMatchObject({ tls: true, url: "https://dev-box.tail1234.ts.net" });
  });
});

describe("TailscaleProvider daemon lifecycle (4.1)", () => {
  it("is a daemon-kind provider supporting both modes", () => {
    const p = new TailscaleProvider(() => ({ code: 0, stdout: "", stderr: "" }));
    expect(p.kind).toBe("daemon");
    expect(p.supportsMode("public")).toBe(true);
    expect(p.supportsMode("private")).toBe(true);
  });

  it("private connect runs `serve` and derives endpoints from status json", async () => {
    const calls: string[][] = [];
    const run: CmdRunner = (args) => {
      calls.push(args);
      if (args[0] === "status") return { code: 0, stdout: JSON.stringify(STATUS), stderr: "" };
      if (args[0] === "serve" && args[1] === "status") return { code: 0, stdout: "{}", stderr: "" };
      return { code: 0, stdout: "", stderr: "" };
    };
    const p = new TailscaleProvider(run, undefined, {
      runServe: async (args) => {
        calls.push(args);
        return { code: 0, stdout: "", stderr: "" };
      },
    });
    const { endpoints } = await p.connect(8000, "private");
    expect(calls.some((c) => c[0] === "serve" && c.includes("localhost:8000"))).toBe(true);
    expect(endpoints.find((e) => e.kind === "mesh")?.url).toBe("http://100.101.22.7:8000");
    expect(p.status().active).toBe(true);
  });

  it("public connect refuses when funnel gates are unmet", async () => {
    const run: CmdRunner = (args) => {
      if (args[0] === "status") return { code: 0, stdout: JSON.stringify(STATUS), stderr: "" };
      if (args[0] === "funnel" && args[1] === "status")
        return { code: 1, stdout: "", stderr: "Funnel is not enabled: node attribute" };
      return { code: 0, stdout: "", stderr: "" };
    };
    const p = new TailscaleProvider(run);
    await expect(p.connect(8000, "public")).rejects.toThrow(/funnel gates/);
  });

  it("probeLive with no serve config falls back to the dashboard's own port (magicdns + mesh listed)", async () => {
    const runAsync = async (args: string[]) =>
      args[0] === "status"
        ? { code: 0, stdout: JSON.stringify({ ...STATUS, BackendState: "Running" }), stderr: "" }
        : { code: 0, stdout: "{}", stderr: "" };
    const p = new TailscaleProvider(undefined, runAsync, { fallbackPort: () => 8000 });
    const eps = await p.probeLive();
    expect(eps.find((e) => e.kind === "magicdns")?.url).toMatch(/^http:\/\/.+:8000$/);
    expect(eps.find((e) => e.kind === "mesh")?.url).toBe("http://100.101.22.7:8000");
  });

  it("probeLive without any port source still reports the url-less live marker", async () => {
    const runAsync = async (args: string[]) =>
      args[0] === "status"
        ? { code: 0, stdout: JSON.stringify({ ...STATUS, BackendState: "Running" }), stderr: "" }
        : { code: 0, stdout: "{}", stderr: "" };
    const p = new TailscaleProvider(undefined, runAsync);
    expect(await p.probeLive()).toEqual([{ kind: "magicdns", url: "", tls: false }]);
  });

  it("disconnect issues an idempotent serve reset", async () => {
    const calls: string[][] = [];
    const p = new TailscaleProvider((args) => { calls.push(args); return { code: 0, stdout: "", stderr: "" }; });
    await p.disconnect(8000);
    expect(calls).toContainEqual(["serve", "reset"]);
  });
});

describe("Serve/Funnel not enabled on the tailnet", () => {
  const PROMPT = "\nServe is not enabled on your tailnet.\nTo enable, visit:\n\n         https://login.tailscale.com/f/serve?node=nJLFZgVqZA21CNTRL\n\n";

  it("parseServeEnableUrl extracts the admin approval link", () => {
    expect(parseServeEnableUrl(PROMPT)).toBe("https://login.tailscale.com/f/serve?node=nJLFZgVqZA21CNTRL");
    expect(parseServeEnableUrl("Funnel is not enabled on your tailnet.\nTo enable, visit:\n https://login.tailscale.com/f/funnel?node=X"))
      .toBe("https://login.tailscale.com/f/funnel?node=X");
    expect(parseServeEnableUrl("Available within your tailnet: https://box.ts.net/")).toBeNull();
  });

  it("connect runs serve through the bounded async runner and records the approval link", async () => {
    const sync = vi.fn((args: string[]) =>
      args[0] === "status" ? { code: 0, stdout: JSON.stringify(STATUS), stderr: "" } : { code: 0, stdout: "{}", stderr: "" },
    );
    const runServe = vi.fn(async () => ({ code: 1, stdout: PROMPT, stderr: "killed" }));
    const p = new TailscaleProvider(sync, undefined, { runServe });
    const { endpoints } = await p.connect(8000, "private");
    expect(runServe).toHaveBeenCalledWith(["serve", "--bg", "--set-path=/", "localhost:8000"]);
    expect(sync.mock.calls.some(([a]) => a[0] === "serve" && a[1] === "--bg")).toBe(false);
    expect(p.approvalUrl()).toBe("https://login.tailscale.com/f/serve?node=nJLFZgVqZA21CNTRL");
    // Direct MagicDNS/mesh on the dashboard port still works without serve.
    expect(endpoints.find((e) => e.kind === "mesh")?.url).toBe("http://100.101.22.7:8000");
  });

  it("a successful serve clears a previously recorded approval link", async () => {
    const sync = () => ({ code: 0, stdout: JSON.stringify(STATUS), stderr: "" });
    let out = PROMPT;
    const p = new TailscaleProvider(sync, undefined, { runServe: async () => ({ code: 0, stdout: out, stderr: "" }) });
    await p.connect(8000, "private");
    out = "Available within your tailnet:\nhttps://box.ts.net/";
    await p.connect(8000, "private");
    expect(p.approvalUrl()).toBeUndefined();
  });
});
});

describe("tunnel-watchdog", () => {
const URL = "https://abc.share.zrok.io";

function makeFetch(responses: Array<Response | Error>): typeof fetch {
  let i = 0;
  return (async () => {
    const r = responses[Math.min(i, responses.length - 1)];
    i += 1;
    if (r instanceof Error) throw r;
    return r;
  }) as unknown as typeof fetch;
}

describe("probeTunnel", () => {
  it("returns ok on 2xx", async () => {
    const f = makeFetch([new Response("{}", { status: 200 })]);
    expect(await probeTunnel(URL, 1000, f)).toEqual({ ok: true, status: 200 });
  });

  it("returns ok on 4xx (auth gate proves edge↔local works)", async () => {
    const f = makeFetch([new Response("", { status: 401 })]);
    expect(await probeTunnel(URL, 1000, f)).toEqual({ ok: true, status: 401 });
  });

  it("returns NOT ok on 5xx", async () => {
    const f = makeFetch([new Response("bad gateway", { status: 502 })]);
    const r = await probeTunnel(URL, 1000, f);
    expect(r.ok).toBe(false);
    expect(r.status).toBe(502);
    expect(r.reason).toMatch(/502/);
  });

  it("returns NOT ok on network error", async () => {
    const f = makeFetch([new Error("ENOTFOUND")]);
    const r = await probeTunnel(URL, 1000, f);
    expect(r.ok).toBe(false);
    expect(r.reason).toMatch(/ENOTFOUND/);
  });
});

describe("watchdog lifecycle", () => {
  beforeEach(() => { _resetForTest(); });
  afterEach(() => { _resetForTest(); });

  it("does not start when disabled", () => {
    startTunnelWatchdog(
      { getUrl: () => URL, recycle: vi.fn(async () => URL) },
      { enabled: false },
    );
    expect(getTunnelWatchdogStatus()).toBeNull();
  });

  it("recycles after threshold consecutive 5xx", async () => {
    const recycle = vi.fn(async () => URL);
    const fetchFn = makeFetch([
      new Response("", { status: 502 }),
      new Response("", { status: 502 }),
    ]);
    startTunnelWatchdog(
      { getUrl: () => URL, recycle, fetchFn, log: () => {} },
      { intervalMs: 1000, failureThreshold: 2, probeTimeoutMs: 500 },
    );
    await _runTickForTest();
    expect(recycle).not.toHaveBeenCalled();
    expect(getTunnelWatchdogStatus()?.consecutiveFailures).toBe(1);

    await _runTickForTest();
    expect(recycle).toHaveBeenCalledTimes(1);
    const s = getTunnelWatchdogStatus()!;
    expect(s.consecutiveFailures).toBe(0);
    expect(s.recycleCount).toBe(1);
    expect(s.lastRecycleAt).toBeGreaterThan(0);
  });

  it("does not recycle on a single failure surrounded by success", async () => {
    const recycle = vi.fn(async () => URL);
    const fetchFn = makeFetch([
      new Response("", { status: 200 }),
      new Response("", { status: 502 }),
      new Response("", { status: 200 }),
    ]);
    startTunnelWatchdog(
      { getUrl: () => URL, recycle, fetchFn, log: () => {} },
      { intervalMs: 1000, failureThreshold: 2, probeTimeoutMs: 500 },
    );
    await _runTickForTest();
    await _runTickForTest();
    await _runTickForTest();
    expect(recycle).not.toHaveBeenCalled();
    expect(getTunnelWatchdogStatus()?.consecutiveFailures).toBe(0);
  });

  it("treats recycle failure as a no-op for stats but flags it for backoff", async () => {
    const recycle = vi.fn(async () => null); // recycle returned no URL
    const fetchFn = makeFetch([
      new Response("", { status: 502 }),
      new Response("", { status: 502 }),
    ]);
    startTunnelWatchdog(
      { getUrl: () => URL, recycle, fetchFn, log: () => {} },
      { intervalMs: 1000, failureThreshold: 2, probeTimeoutMs: 500 },
    );
    await _runTickForTest();
    await _runTickForTest();
    expect(recycle).toHaveBeenCalledTimes(1);
    expect(getTunnelWatchdogStatus()?.recycleCount).toBe(1);
  });

  it("skips probing when no tunnel URL", async () => {
    const recycle = vi.fn(async () => URL);
    const fetchFn = vi.fn();
    startTunnelWatchdog(
      { getUrl: () => null, recycle, fetchFn: fetchFn as any, log: () => {} },
      { intervalMs: 1000, failureThreshold: 2, probeTimeoutMs: 500 },
    );
    await _runTickForTest();
    expect(fetchFn).not.toHaveBeenCalled();
    expect(recycle).not.toHaveBeenCalled();
  });

  it("stop clears state", () => {
    startTunnelWatchdog(
      { getUrl: () => URL, recycle: vi.fn(async () => URL), log: () => {} },
      { intervalMs: 1000 },
    );
    expect(getTunnelWatchdogStatus()).not.toBeNull();
    stopTunnelWatchdog();
    expect(getTunnelWatchdogStatus()).toBeNull();
  });
});
});

describe("tunnel-zerotier", () => {
const NETID = "8056c2e21c000001";
const LISTNETWORKS = [
  { nwid: NETID, name: "my-net", status: "OK", assignedAddresses: ["10.147.20.5/24", "fdff::1/88"] },
];
const listJson = JSON.stringify(LISTNETWORKS);

function runner(map: Record<string, CmdResult>): CmdRunner {
  return (args) => map[args.join(" ")] ?? { code: 0, stdout: "", stderr: "" };
}
type CmdResult = { code: number; stdout: string; stderr: string };

describe("zerotier pure helpers (5.1/5.3)", () => {
  it("parseAssignedIpv4 strips the CIDR suffix and picks IPv4", () => {
    expect(parseAssignedIpv4(LISTNETWORKS, NETID)).toBe("10.147.20.5");
    expect(parseAssignedIpv4(LISTNETWORKS, "unknown")).toBeNull();
  });

  it("isNetworkAuthorized requires OK status + assigned IPv4", () => {
    expect(isNetworkAuthorized(LISTNETWORKS, NETID)).toBe(true);
    expect(isNetworkAuthorized([{ nwid: NETID, status: "REQUESTING_CONFIGURATION", assignedAddresses: [] }], NETID)).toBe(false);
  });

  it("deriveMeshEndpoint is a no-TLS, no-name mesh IP (5.3)", () => {
    expect(deriveMeshEndpoint("10.147.20.5", 8000)).toEqual({
      kind: "mesh",
      url: "http://10.147.20.5:8000",
      tls: false,
    });
  });
});

describe("ZeroTierProvider (5.1/5.2)", () => {
  it("is private-only: rejects public mode (5.2)", () => {
    const p = new ZeroTierProvider({ networkId: NETID, run: runner({}) });
    expect(p.supportsMode("public")).toBe(false);
    expect(p.supportsMode("private")).toBe(true);
  });

  it("connect joins the network and yields a mesh endpoint (5.1)", async () => {
    const calls: string[][] = [];
    const run: CmdRunner = (args) => {
      calls.push(args);
      if (args.join(" ") === "-j listnetworks") return { code: 0, stdout: listJson, stderr: "" };
      return { code: 0, stdout: "", stderr: "" };
    };
    const p = new ZeroTierProvider({ networkId: NETID, run });
    const { endpoints } = await p.connect(8000, "private");
    expect(calls).toContainEqual(["join", NETID]);
    expect(endpoints).toEqual([{ kind: "mesh", url: "http://10.147.20.5:8000", tls: false }]);
    expect(p.status().active).toBe(true);
  });

  it("connect refuses public mode", async () => {
    const p = new ZeroTierProvider({ networkId: NETID, run: runner({}) });
    await expect(p.connect(8000, "public")).rejects.toThrow(/private-only/);
  });

  it("connect without a configured networkId rejects (no join attempted)", async () => {
    const calls: string[][] = [];
    const p = new ZeroTierProvider({ run: (a) => { calls.push(a); return { code: 0, stdout: "", stderr: "" }; } });
    await expect(p.connect(8000, "private")).rejects.toThrow(/networkId not configured/);
    expect(calls).toEqual([]);
  });

  it("no assigned IP (unauthorized node) yields no endpoints", async () => {
    const run: CmdRunner = (args) =>
      args.join(" ") === "-j listnetworks"
        ? { code: 0, stdout: JSON.stringify([{ nwid: NETID, status: "ACCESS_DENIED", assignedAddresses: [] }]), stderr: "" }
        : { code: 0, stdout: "", stderr: "" };
    const p = new ZeroTierProvider({ networkId: NETID, run });
    const { endpoints } = await p.connect(8000, "private");
    expect(endpoints).toEqual([]);
    expect(p.status().active).toBe(false);
  });

  it("disconnect issues the destructive leave", async () => {
    const calls: string[][] = [];
    const p = new ZeroTierProvider({ networkId: NETID, run: (a) => { calls.push(a); return { code: 0, stdout: "", stderr: "" }; } });
    await p.disconnect(8000);
    expect(calls).toContainEqual(["leave", NETID]);
  });
});
});
