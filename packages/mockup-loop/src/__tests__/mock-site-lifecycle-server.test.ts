/**
 * L1 — the lifecycle HTTP surface of the mock-site plugin against a real Vite dev server: `__mock/health`, `__mock/client-error`,
 * `__mock/boot-guard.js`, the proof file, the optimizer 504 classifier and its guarded restart. Also the pure classifier.
 * See change: harden-mock-site-lifecycle (test-plan #ME7, #ME8, #MX8; regressions of tasks 1.1, 1.2, 1.4).
 */
import * as fs from "node:fs";
import * as http from "node:http";
import * as os from "node:os";
import * as path from "node:path";
import { createServer, type ViteDevServer } from "vite";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CLOSED_MSG, createOptimizerWatch, OUTDATED_MSG, PROCESSING_MSG, parseDepRequest, restartLimiter } from "../mock-site/optimizer-watch.mjs";
import { mockSite, redactPaths } from "../mock-site/plugin.mjs";
import { cacheDirOf, readProofs } from "../mock-site/root-id.mjs";
import { rmFixtureRoot } from "./mock-site-fake-launcher";
import { makeFixture } from "./mock-site-fixture";

type Res = { status: number; body: string; headers: http.IncomingHttpHeaders; statusMessage: string };
function req(port: number, method: string, p: string, opts: { body?: string; headers?: Record<string, string>; host?: string; localAddress?: string } = {}): Promise<Res> {
  return new Promise((resolve, reject) => {
    const r = http.request({ agent: false, host: opts.host ?? "127.0.0.1", port, method, path: p, headers: opts.headers, localAddress: opts.localAddress }, (res) => {
      let b = "";
      res.on("data", (c) => (b += c));
      res.on("end", () => resolve({ status: res.statusCode ?? 0, body: b, headers: res.headers, statusMessage: res.statusMessage ?? "" }));
    });
    r.on("error", reject);
    if (opts.body !== undefined) r.write(opts.body);
    r.end();
  });
}
const lanIp = (): string | null => {
  for (const list of Object.values(os.networkInterfaces())) for (const a of list ?? []) if (a.family === "IPv4" && !a.internal) return a.address;
  return null;
};
const roots: string[] = [];
const servers: ViteDevServer[] = [];
async function start(opts: { base?: string; lan?: boolean } = {}): Promise<{ server: ViteDevServer; port: number; root: string; base: string }> {
  const root = makeFixture();
  roots.push(root);
  const server = await createServer({
    configFile: false, logLevel: "silent", base: opts.base ?? "/",
    plugins: [mockSite({ projectRoot: root, app: "./mock-site.app.tsx", lan: opts.lan })],
    server: { port: 0 },
  });
  servers.push(server);
  await server.listen();
  return { server, port: (server.httpServer!.address() as { port: number }).port, root, base: opts.base ?? "/" };
}
afterEach(async () => {
  vi.useRealTimers();
  for (const s of servers.splice(0)) {
    await Promise.race([s.close(), new Promise((r) => setTimeout(r, 5000))]);
    (s.httpServer as { closeAllConnections?: () => void } | null)?.closeAllConnections?.();
  }
  for (const r of roots.splice(0)) rmFixtureRoot(r);
  restartLimiter().restarts.length = 0;
});

const post = (port: number, base: string, body: unknown, headers: Record<string, string> = {}) =>
  req(port, "POST", `${base}__mock/client-error`, { body: typeof body === "string" ? body : JSON.stringify(body), headers: { "content-type": "text/plain", ...headers } });
const health = async (port: number, base: string, headers: Record<string, string> = {}) => JSON.parse((await req(port, "GET", `${base}__mock/health`, { headers })).body);

describe("ME7 — endpoints honour the base and classify the peer", () => {
  it("answers only under the base; the proof file carries pid, port, base and lan", async () => {
    const { port, root } = await start({ base: "/some/prefix/" });
    expect((await req(port, "GET", "/some/prefix/__mock/health")).status).toBe(200);
    for (const p of ["/__mock/health", "/__mock/boot-guard.js"]) expect((await req(port, "GET", p)).body, p).not.toContain("mockSite");
    const js = await req(port, "GET", "/some/prefix/__mock/boot-guard.js");
    expect(js.status).toBe(200);
    expect(js.headers["content-type"]).toContain("javascript");
    expect(js.body).toContain("__mock_retry");
    expect((await req(port, "POST", "/__mock/client-error", { body: "{}", headers: { "content-type": "text/plain" } })).status).toBe(404);
    expect((await post(port, "/some/prefix/", { kind: "load", message: "x" })).status).toBe(204);
    await vi.waitFor(() => expect(readProofs(root)).toHaveLength(1));
    expect(readProofs(root)[0]).toMatchObject({ pid: process.pid, port, base: "/some/prefix/", lan: false });
    const html = await req(port, "GET", "/some/prefix/");
    expect(html.body).toContain('<script src="__mock/boot-guard.js"></script><script type="module"'); // base-relative, ahead of the module entry
  }, 30_000);

  it("loopback peer ⇒ full health; X-Forwarded-For / Forwarded ⇒ reduced (no pid, startedAt, error text)", async () => {
    const { port } = await start();
    await post(port, "/", { kind: "error", message: "boom at /Users/me/app/src/x.ts" });
    const full = await health(port, "/");
    expect(full).toMatchObject({ mockSite: true, pid: process.pid, port });
    expect(typeof full.startedAt).toBe("number");
    expect(full.pageErrors).toHaveLength(1);
    for (const h of [{ "x-forwarded-for": "203.0.113.9" }, { forwarded: "for=203.0.113.9" }] as Record<string, string>[]) {
      const red = await health(port, "/", h);
      expect(red.mockSite).toBe(true);
      expect(red.rootId).toBe(full.rootId);
      expect(red.pid).toBeUndefined();
      expect(red.startedAt).toBeUndefined();
      expect(red.pageErrors).toBeUndefined();
      expect(red.pageErrorCount).toBe(1);
      expect(typeof red.optimizer.recentOutdated).toBe("boolean");
      expect(JSON.stringify(red)).not.toContain("boom");
    }
  }, 30_000);

  it.skipIf(!lanIp())("a LAN socket peer gets the reduced document too", async () => {
    const ip = lanIp()!;
    const { port } = await start({ lan: true });
    const r = JSON.parse((await req(port, "GET", "/__mock/health", { host: ip, localAddress: ip })).body);
    expect(r.mockSite).toBe(true);
    expect(r.pid).toBeUndefined();
    expect(r.startedAt).toBeUndefined();
  }, 30_000);

  it("stored page errors contain no absolute path or /@fs/ URL", async () => {
    const { port } = await start();
    const msgs = ["Failed to fetch http://localhost:5299/@fs/Users/me/proj/node_modules/.vite-mock-site/deps/react.js?v=1", "at /Users/me/proj/src/a.tsx:3:4", "C:\\Users\\me\\proj\\a.ts failed", "file:///home/me/x.js"];
    for (let i = 0; i < msgs.length; i++) {
      await post(port, "/", { kind: "load", message: msgs[i] }, { "x-forwarded-for": `10.0.0.${i}` });
    }
    const stored = (await health(port, "/")).pageErrors.map((e: { message: string }) => e.message).join("\n");
    expect(stored).not.toMatch(/\/@fs\/|\/Users\/|\/home\/|C:\\/);
    expect(redactPaths("/some/prefix/")).toBe("<path>");
  }, 30_000);
});

describe("ME8 — the client-error endpoint is informational and bounded", () => {
  beforeEach(() => { vi.useFakeTimers({ toFake: ["Date"], now: 1_700_000_000_000 }); });
  const tick = (ms = 1100) => vi.setSystemTime(Date.now() + ms);

  it("2048 B accepted, 2049 B ⇒ 413; message cut to 500 chars; text/plain JSON parsed; rate-limited posts answer 204 with the ring untouched", async () => {
    const { port } = await start();
    const pad = (n: number) => JSON.stringify({ kind: "load", message: "m".repeat(n) });
    const ok = pad(2048 - pad(0).length);
    expect(Buffer.byteLength(ok)).toBe(2048);
    expect((await post(port, "/", ok)).status).toBe(204);
    tick();
    const big = pad(2048 - pad(0).length + 1);
    expect(Buffer.byteLength(big)).toBe(2049);
    expect((await post(port, "/", big)).status).toBe(413);
    expect((await health(port, "/")).pageErrors[0].message).toHaveLength(500);
    tick();
    await post(port, "/", { kind: "load", message: "a".repeat(501) });
    expect((await health(port, "/")).pageErrors.at(-1).message).toHaveLength(500);
    tick();
    // one peer twice within a second: the second is answered 204 and not stored
    const before = (await health(port, "/")).pageErrors.length;
    expect((await post(port, "/", { kind: "error", message: "first" }, { "x-forwarded-for": "9.9.9.9" })).status).toBe(204);
    expect((await post(port, "/", { kind: "error", message: "second" }, { "x-forwarded-for": "9.9.9.9" })).status).toBe(204);
    const msgs = (await health(port, "/")).pageErrors.map((e: { message: string }) => e.message);
    expect(msgs).toContain("first");
    expect(msgs).not.toContain("second");
    expect(before).toBeGreaterThan(0);
  }, 30_000);

  it("ring of 20 (oldest evicted); a site-wide cap of 5/s holds against 6 spoofed X-Forwarded-For values; a mount beacon clears the ring", async () => {
    const { port } = await start();
    for (let i = 0; i < 21; i++) { await post(port, "/", { kind: "error", message: `e${i}` }, { "x-forwarded-for": `10.1.0.${i}` }); tick(); }
    const ring = (await health(port, "/")).full ?? (await health(port, "/")).pageErrors;
    // the full document shows the last three; the count is what bounds the ring
    expect((await health(port, "/")).pageErrorCount).toBe(20);
    expect(ring.map((e: { message: string }) => e.message)).toEqual(["e18", "e19", "e20"]);
    tick(1100);
    for (let i = 0; i < 6; i++) await post(port, "/", { kind: "error", message: `s${i}` }, { "x-forwarded-for": `10.2.0.${i}` });
    const after = (await health(port, "/")).pageErrors.map((e: { message: string }) => e.message);
    expect(after).toContain("s4");
    expect(after).not.toContain("s5"); // the 6th within a second is dropped
    tick();
    await post(port, "/", { kind: "mounted", retry: false });
    expect((await health(port, "/")).pageErrorCount).toBe(0);
  }, 60_000);

  it("a client claim of an outdated dependency changes nothing; the markup of a message is stored as text", async () => {
    const { port, server } = await start();
    const restart = vi.spyOn(server, "restart").mockResolvedValue(undefined);
    await post(port, "/", { kind: "outdated", message: "dep keeps 504" });
    tick();
    await post(port, "/", { kind: "error", message: "<img src=x onerror=alert(1)>" });
    const h = await health(port, "/");
    expect(restart).not.toHaveBeenCalled();
    expect(h.optimizer.restarts).toBe(0);
    expect(h.optimizer.degraded).toBeNull();
    expect(h.pageErrors.at(-1).message).toBe("<img src=x onerror=alert(1)>");
    expect(h.pageErrors.every((e: { source: string }) => e.source === "client-reported")).toBe(true);
  }, 30_000);
});

describe("client-error store hardening", () => {
  it("a mount beacon from a peer that just reported an error still clears the ring (it bypasses the rate limits)", async () => {
    const { port } = await start();
    await post(port, "/", { kind: "error", message: "early" }, { "x-forwarded-for": "8.8.8.8" });
    await post(port, "/", { kind: "mounted", retry: false }, { "x-forwarded-for": "8.8.8.8" }); // same peer, same second
    expect((await health(port, "/")).pageErrorCount).toBe(0);
  }, 30_000);
  it("redacts non-ASCII directory names and Windows paths written with forward slashes", () => {
    for (const msg of ["Failed at /项目/secret.ts", "at C:/Users/me/project/a.ts:3", "at /Users/müller/proj/x.ts", "see C:\\Users\\me\\a.ts"]) {
      expect(redactPaths(msg), msg).not.toMatch(/项目|secret|Users|müller|me\/|C:/);
    }
  });
  it("a chunked body over the cap is answered 413 as soon as it exceeds it", async () => {
    const { port } = await start();
    const res = await new Promise<number>((resolve) => {
      const r = http.request({ host: "127.0.0.1", port, method: "POST", path: "/__mock/client-error", headers: { "content-type": "text/plain", "transfer-encoding": "chunked" } }, (x) => resolve(x.statusCode ?? 0));
      r.on("error", () => resolve(0));
      r.write("x".repeat(3000));
      setTimeout(() => r.end(), 200); // the sender keeps the stream open: the answer must not wait for `end`
    });
    expect(res).toBe(413);
  }, 30_000);
});

describe("MX8 — optimizer 504 classification and the guarded restart (pure)", () => {
  it("a hash is the WHOLE ?v= value, and a 200 for another dependency does not heal an unresolved failure", () => {
    expect(parseDepRequest("/x/deps/a.js?v=abc123-old")).toBeNull();
    expect(parseDepRequest("/x/deps/a.js?v=abc123&t=1")).toEqual({ path: "/x/deps/a.js", v: "abc123" });
    const w = createOptimizerWatch({ now: () => 1, currentHash: () => "c0ffee" });
    w.observe("/x/deps/react.js?v=c0ffee", 504, PROCESSING_MSG);
    w.observe("/x/deps/lodash.js?v=c0ffee", 200, "OK");
    expect(w.snapshot().degraded).toContain("Optimize Deps Processing Error");
    w.observe("/x/deps/react.js?v=c0ffee", 200, "OK");
    expect(w.snapshot().degraded).toBeNull();
  });
  const clock = () => { let t = 1_000_000; return { now: () => t, advance: (ms: number) => { t += ms; } }; };
  const dep = (v: string) => `/@fs/p/node_modules/.vite-mock-site/ab/deps/react.js?v=${v}`;
  it("parseDepRequest reads the path and ?v= of a /deps/ request only", () => {
    expect(parseDepRequest(dep("abc123"))).toEqual({ path: "/@fs/p/node_modules/.vite-mock-site/ab/deps/react.js", v: "abc123" });
    expect(parseDepRequest("/src/main.tsx?v=abc")).toBeNull();
    expect(parseDepRequest("/x/deps/react.js")).toBeNull();
  });
  it("(a) stale-hash 504s mark recentOutdated for 30 s and never restart", () => {
    const c = clock(); const restart = vi.fn();
    const w = createOptimizerWatch({ now: c.now, currentHash: () => "c0ffee", restart });
    w.observe(dep("d00d01"), 504, OUTDATED_MSG); c.advance(3000); w.observe(dep("d00d01"), 504, OUTDATED_MSG);
    expect(w.snapshot()).toMatchObject({ outdated: 2, recentOutdated: true, restarts: 0, degraded: null });
    c.advance(31_000);
    expect(w.snapshot().recentOutdated).toBe(false);
    expect(restart).not.toHaveBeenCalled();
  });
  it("(b) processing-error / outdated-request 504s are counted and make the site degraded, never a restart; a later 200 heals", () => {
    const c = clock(); const restart = vi.fn();
    const w = createOptimizerWatch({ now: c.now, currentHash: () => "c0ffee", restart });
    w.observe(dep("c0ffee"), 504, PROCESSING_MSG);
    expect(w.snapshot().degraded).toContain("Optimize Deps Processing Error");
    c.advance(100); w.observe(dep("c0ffee"), 200, "OK");
    expect(w.snapshot().degraded).toBeNull();
    w.observe(dep("c0ffee"), 504, CLOSED_MSG);
    expect(w.snapshot()).toMatchObject({ outdatedRequest: 1, processing: 1 });
    expect(w.snapshot().degraded).toContain("Outdated Request");
    expect(restart).not.toHaveBeenCalled();
  });
  it("(c) a current-hash outdated 504 on one dep path twice ≥ 2 s apart restarts once; two within 2 s do not", () => {
    const c = clock(); const restart = vi.fn();
    const w = createOptimizerWatch({ now: c.now, currentHash: () => "c0ffee", restart });
    w.observe(dep("c0ffee"), 504, OUTDATED_MSG); c.advance(500); w.observe(dep("c0ffee"), 504, OUTDATED_MSG);
    expect(restart).not.toHaveBeenCalled();
    c.advance(2000); w.observe(dep("c0ffee"), 504, OUTDATED_MSG);
    expect(restart).toHaveBeenCalledTimes(1);
    expect(w.snapshot().restarts).toBe(1);
  });
  it("(d) a second pair within 60 s is rate-limited and `degraded` names the limit; (e) the 4th restart in the process is refused", () => {
    const c = clock(); const restart = vi.fn();
    const w = createOptimizerWatch({ now: c.now, currentHash: () => "c0ffee", restart, cacheDir: "/cache" });
    const pair = () => { w.observe(dep("c0ffee"), 504, OUTDATED_MSG); c.advance(2100); w.observe(dep("c0ffee"), 504, OUTDATED_MSG); };
    pair();
    expect(restart).toHaveBeenCalledTimes(1);
    pair();
    expect(restart).toHaveBeenCalledTimes(1);
    expect(w.snapshot().degraded).toMatch(/rate limit: one forced re-optimize per 60 s/);
    for (let i = 0; i < 2; i++) { c.advance(61_000); pair(); }
    expect(restart).toHaveBeenCalledTimes(3);
    c.advance(61_000); pair();
    expect(restart).toHaveBeenCalledTimes(3);
    expect(w.snapshot().degraded).toMatch(/3 forced re-optimizes already done/);
  });
  it("(f) the limiter survives a new plugin instance (it lives on globalThis)", () => {
    const c = clock(); const restart = vi.fn();
    const first = createOptimizerWatch({ now: c.now, currentHash: () => "c0ffee", restart });
    first.observe(dep("c0ffee"), 504, OUTDATED_MSG); c.advance(2100); first.observe(dep("c0ffee"), 504, OUTDATED_MSG);
    const second = createOptimizerWatch({ now: c.now, currentHash: () => "c0ffee", restart });
    c.advance(1000);
    second.observe(dep("c0ffee"), 504, OUTDATED_MSG); c.advance(2100); second.observe(dep("c0ffee"), 504, OUTDATED_MSG);
    expect(restart).toHaveBeenCalledTimes(1);
  });
  it("T3: when the optimizer's current hash is unreachable there is no runtime restart, only `degraded`", () => {
    const c = clock(); const restart = vi.fn();
    const w = createOptimizerWatch({ now: c.now, currentHash: () => undefined, restart, cacheDir: "/cache/dir" });
    w.observe(dep("beef01"), 504, OUTDATED_MSG); c.advance(2100); w.observe(dep("beef01"), 504, OUTDATED_MSG);
    expect(restart).not.toHaveBeenCalled();
    expect(w.snapshot().degraded).toContain("delete /cache/dir");
  });
});

describe("MX8 — real Vite: stale tabs vs a corrupt cache (regression for task 1.4)", () => {
  /** Trigger the optimizer through the entry module and return one optimized-dependency URL (carrying the CURRENT hash). */
  async function warmUp(port: number, root: string): Promise<string> {
    const html = (await req(port, "GET", "/")).body;
    const entry = /src="([^"]*main\.tsx)"/.exec(html)![1];
    let dep: string | undefined;
    await vi.waitFor(async () => {
      const mod = (await req(port, "GET", entry)).body;
      dep = /["'](\/[^"']*\/deps\/react-dom_client\.js\?v=[0-9a-f]+)["']/.exec(mod)?.[1];
      expect(dep).toBeDefined();
      expect(fs.existsSync(path.join(cacheDirOf(root), "deps", "_metadata.json"))).toBe(true);
    }, { timeout: 60_000, interval: 500 });
    return dep!;
  }
  it("a healthy site never restarts; a dep file deleted from disk (504 carrying the CURRENT hash) twice ≥ 2 s apart restarts exactly once", async () => {
    const { port, server, root } = await start();
    const restart = vi.spyOn(server, "restart").mockResolvedValue(undefined);
    const dep = await warmUp(port, root);
    const [depPath, query] = dep.split("?");
    expect((await req(port, "GET", dep)).status).toBe(200);
    expect((await health(port, "/")).optimizer).toMatchObject({ outdated: 0, restarts: 0, degraded: null });
    expect(restart).not.toHaveBeenCalled();
    // a cache that is stale on disk: a dep not fetched yet is gone while the metadata still claims it (a fetched one sits in Vite's memory)
    const depsDir = path.join(cacheDirOf(root), "deps");
    const other = fs.readdirSync(depsDir).find((f) => f.endsWith(".js") && !f.startsWith("react-dom_client") && !f.startsWith("chunk-"))!;
    expect(other).toBeDefined();
    const otherUrl = `${depPath.replace(/[^/]+$/, other)}?${query}`;
    fs.rmSync(path.join(depsDir, other));
    const first = await req(port, "GET", otherUrl);
    expect(first.status).toBe(504);
    expect(first.statusMessage).toBe(OUTDATED_MSG);
    await new Promise((r) => setTimeout(r, 2100));
    expect((await req(port, "GET", otherUrl)).status).toBe(504);
    await vi.waitFor(() => expect(restart).toHaveBeenCalledTimes(1));
    expect(restart).toHaveBeenCalledWith(true);
    expect((await health(port, "/")).optimizer).toMatchObject({ restarts: 1, recentOutdated: true });
  }, 120_000);
});
