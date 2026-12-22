import { type ChildProcess, spawn } from "node:child_process";
import * as fs from "node:fs";
import * as http from "node:http";
import * as net from "node:net";
import * as path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { vi } from "vitest";
import { cacheDirOf } from "../mock-site/root-id.mjs";
import { makeFixture } from "./mock-site-fixture";

const ROOT_ID_MODULE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../mock-site/root-id.mjs");

/**
 * A project whose declared launcher is a tiny node script (no Vite, no options file, so a start costs only a node boot).
 * It honours `--port` / `--base`, appends `{argv, at}` to `$FAKE_LOG`, answers the marker, `__mock/health` (full for a direct
 * peer, reduced behind `X-Forwarded-For`), writes the `site-<port>.json` proof file like the real plugin, and is shaped by env
 * knobs read at spawn time:
 *  - `FAKE_READY_FILE`   listen at once, but answer every request `503` until that file exists, then serve the marker;
 *  - `FAKE_IGNORE_BASE`  serve the marker at THIS base whatever `--base` says (a launcher that ignores the flag);
 *  - `FAKE_PRINT_EVERY_MS`  print a line at that interval (a launcher that makes progress but is not ready);
 *  - `FAKE_CRASH`        exit 1 right away (a start that fails);
 *  - `FAKE_NO_HEALTH` / `FAKE_NO_PROOF`  behave like a pre-change site (marker only / no proof file);
 *  - `FAKE_ROOTID`       health claims this root id (a spoof);
 *  - `FAKE_DEP_STATUS`, `FAKE_DEP_504_UNTIL_FORCE`, `FAKE_MODULE_STATUS`, `FAKE_OPTIMIZER_KIND`  shape the warm-up probe.
 * See change: harden-mock-site-lifecycle (test-plan #ME3, #ME6, #MX2, #MX7, #MX10).
 */
const LAUNCHER = `import http from "node:http"; import fs from "node:fs"; import path from "node:path";
import { rootIdOf, cacheDirOf } from ${JSON.stringify(pathToFileURL(ROOT_ID_MODULE).href)};
const a = process.argv; const val = (f) => { const i = a.indexOf(f); return i >= 0 ? a[i + 1] : undefined; };
if (process.env.FAKE_LOG) fs.appendFileSync(process.env.FAKE_LOG, JSON.stringify({ argv: a.slice(2), at: Date.now() }) + "\\n");
const base = process.env.FAKE_IGNORE_BASE ?? val("--base") ?? "/";
const port = Number(val("--port"));
const ready = () => !process.env.FAKE_READY_FILE || fs.existsSync(process.env.FAKE_READY_FILE);
const healed = a.includes("--force");
const send = (s, code, body, type = "application/json") => { s.statusCode = code; s.setHeader("content-type", type); s.end(typeof body === "string" ? body : JSON.stringify(body)); };
console.log("fake-launcher: waiting for readiness on base " + base);
if (process.env.FAKE_PRINT_EVERY_MS) setInterval(() => console.log("fake-launcher: still working"), Number(process.env.FAKE_PRINT_EVERY_MS));
if (process.env.FAKE_CRASH) { console.error("fake-launcher: boom"); process.exit(1); }
http.createServer((q, s) => {
  if (!ready()) { s.statusCode = 503; return s.end('{"starting":true}'); }
  const u = q.url.split("?")[0];
  if (u === base + "__mock/decisions") return send(s, 200, '{"mockSite":true}');
  if (u === base + "__mock/health" && !process.env.FAKE_NO_HEALTH) {
    const optimizer = { outdated: 0, processing: 0, outdatedRequest: 0, restarts: 0, recentOutdated: false, lastKind: process.env.FAKE_OPTIMIZER_KIND ?? null, degraded: null };
    const doc = { mockSite: true, rootId: process.env.FAKE_ROOTID ?? rootIdOf(process.cwd()), base, lan: false, optimizer, pageErrorCount: 0 };
    return send(s, 200, q.headers["x-forwarded-for"] ? doc : { ...doc, pid: process.pid, port, startedAt: started, pageErrors: [] });
  }
  if (u === base) return send(s, 200, '<html><body><div id="root"></div><script type="module" src="' + base + 'main.js"></script></body></html>', "text/html");
  if (u === base + "main.js") return send(s, Number(process.env.FAKE_MODULE_STATUS ?? 200), 'import a from "' + base + '@fs/x/deps/a.js?v=abc123";\\nexport default a;', "text/javascript");
  if (u === base + "@fs/x/deps/a.js") {
    const st = process.env.FAKE_DEP_504_UNTIL_FORCE ? (healed ? 200 : 504) : Number(process.env.FAKE_DEP_STATUS ?? 200);
    s.statusMessage = st === 504 ? "Outdated Optimize Dep" : s.statusMessage; return send(s, st, "export default 1;", "text/javascript");
  }
  s.statusCode = 404; s.end();
}).listen(port, "127.0.0.1", () => {
  if (process.env.FAKE_NO_PROOF) return;
  const dir = cacheDirOf(process.cwd()); fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, "site-" + port + ".json"), JSON.stringify({ pid: process.pid, port, startedAt: started, base, lan: false }));
});
const started = Date.now();
`;

export function makeFakeLauncherProject(opts: { appBase?: string } = {}): { root: string; launcher: string; log: string } {
  const root = makeFixture();
  fs.rmSync(path.join(root, "mockups", "mock-site.config.ts")); // no options file: nothing is loaded through Vite
  fs.writeFileSync(path.join(root, "vite.config.mjs"), `export default { ${opts.appBase ? `base: ${JSON.stringify(opts.appBase)}, ` : ""}define: { __FX__: '1' } };\n`);
  fs.writeFileSync(path.join(root, "fake-launcher.mjs"), LAUNCHER);
  fs.writeFileSync(path.join(root, "package.json"), JSON.stringify({ name: "fx", private: true, type: "module", mockSite: { launcher: "fake-launcher.mjs", config: "vite.config.mjs" } }));
  return { root, launcher: path.join(root, "fake-launcher.mjs"), log: path.join(root, "argv.log") };
}

export const freePort = (): Promise<number> =>
  new Promise((r) => {
    const s = net.createServer();
    s.listen(0, "127.0.0.1", () => {
      const p = (s.address() as net.AddressInfo).port;
      s.close(() => r(p));
    });
  });

export const portRefused = (port: number): Promise<boolean> =>
  new Promise((r) => {
    const s = net.connect(port, "127.0.0.1");
    s.on("connect", () => {
      s.destroy();
      r(false);
    });
    s.on("error", () => r(true));
  });

export const httpGet = (port: number, p: string): Promise<{ status: number; body: string }> =>
  new Promise((resolve) => {
    const req = http.get({ host: "127.0.0.1", port, path: p, agent: false, timeout: 5000 }, (res) => {
      let b = "";
      res.on("data", (c) => (b += c));
      res.on("end", () => resolve({ status: res.statusCode ?? 0, body: b }));
    });
    req.on("error", () => resolve({ status: 0, body: "" }));
  });

export const launchLog = (log: string): { argv: string[]; at: number }[] =>
  fs.existsSync(log) ? fs.readFileSync(log, "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l)) : [];

const realSetTimeout = globalThis.setTimeout;
/** A real-time sleep that the fake timers of `runWithFakeClock` do not touch. */
export const realSleep = (ms: number): Promise<void> => new Promise<void>((r) => realSetTimeout(r, ms));

/**
 * Advance an ALREADY-INSTALLED fake clock (`vi.useFakeTimers`, installed by the caller so the case itself fakes the clock)
 * by `stepMs` per `realMs` of real time until `settled()` is true; `onTick(elapsedFakeMs)` runs on every step.
 * The launcher child, sockets and probe stay real. Returns the fake time elapsed since the call.
 */
export async function driveFakeClock(
  settled: () => boolean,
  onTick: (elapsedMs: number) => void | Promise<void> = () => {},
  { stepMs = 1000, realMs = 25 }: { stepMs?: number; realMs?: number } = {},
): Promise<number> {
  const t0 = Date.now();
  let tick = 0;
  while (!settled()) {
    await realSleep(realMs);
    await vi.advanceTimersByTimeAsync(stepMs);
    tick++;
    await onTick(Date.now() - t0);
    if (tick > 400) throw new Error("the start never settled");
  }
  return Date.now() - t0;
}

/**
 * Run `start` while the fake clock (`Date`/`setTimeout`/`clearTimeout`) advances 1 s per real 25 ms; `onTick(elapsedFakeMs)`
 * runs on every step. See change: serve-live-previews-on-capability-origin (D11); migrate-budget-assertions (B-mockup-01).
 */
export async function runWithFakeClock<T>(start: () => Promise<T>, onTick: (elapsedMs: number) => void | Promise<void> = () => {}): Promise<{ result: T; elapsedMs: number; settledAt: number }> {
  vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] });
  let settled = false;
  const p = start().finally(() => {
    settled = true;
  });
  const elapsedMs = await driveFakeClock(() => settled, onTick);
  const result = await p;
  vi.useRealTimers();
  return { result, elapsedMs, settledAt: elapsedMs };
}

/** Remove a fixture root AND its per-root cache dir inside the (shared, symlinked) node_modules. */
export function rmFixtureRoot(root: string): void {
  try { fs.rmSync(cacheDirOf(root), { recursive: true, force: true }); } catch { /* best-effort */ }
  fs.rmSync(root, { recursive: true, force: true });
}

/** The `serve_mock_site` tool on a fake pi whose `events.emit` hands every reservation probe to `onProbe`. */
type Probe = { port: number; pending?: Promise<unknown>; signal: AbortSignal };
export type ServeTool = { execute: (id: string, p: any, signal?: AbortSignal, onUpdate?: (u: unknown) => void, ctx?: { cwd?: string }) => Promise<{ content: { text: string }[]; details: any }> };
export async function makeServeTool(onProbe?: (p: Probe) => void): Promise<{ tool: ServeTool; emitted: Probe[]; handlers: Map<string, () => Promise<void>> }> {
  const { default: frontendMockupLoop } = await import("../extension.js");
  const tools = new Map<string, ServeTool>();
  const handlers = new Map<string, () => Promise<void>>();
  const emitted: Probe[] = [];
  const pi: any = { registerTool: (t: any) => tools.set(t.name, t), registerCommand() {}, on: (e: string, h: () => Promise<void>) => handlers.set(e, h), events: { emit: (channel: string, d: Probe) => { if (channel !== "mock-site:base-reservation") return; emitted.push(d); onProbe?.(d); } } }; // `mockup:served` announcements are not reservation probes
  frontendMockupLoop(pi);
  return { tool: tools.get("serve_mock_site")!, emitted, handlers };
}

/** A "foreign" site: the fake launcher started by someone else (own process, own cwd = the root). */
export function spawnForeignSite(root: string, port: number, extraArgs: string[] = [], env: Record<string, string> = {}): ChildProcess {
  return spawn(process.execPath, [path.join(root, "fake-launcher.mjs"), "--port", String(port), ...extraArgs], { cwd: root, env: { ...process.env, ...env }, stdio: "ignore" });
}

export async function waitFor(cond: () => boolean | Promise<boolean>, ms = 15_000, step = 50): Promise<void> {
  const t0 = Date.now();
  while (!(await cond())) {
    if (Date.now() - t0 > ms) throw new Error("waitFor timed out");
    await new Promise((r) => setTimeout(r, step));
  }
}

/**
 * Stop a foreground `serve-cli.mjs` child WITHOUT orphaning its Vite server: SIGTERM (serve-cli forwards it
 * to Vite and exits when Vite exits), wait up to `ms`, then SIGKILL as a last resort. A bare SIGKILL of the
 * wrapper skips the forwarding and leaves Vite + its esbuild service running, reparented to init.
 */
export async function stopForeground(child: ChildProcess, ms = 10_000): Promise<void> {
  if (child.exitCode !== null || child.signalCode !== null) return;
  const exited = new Promise<void>((r) => child.once("exit", () => r()));
  child.kill("SIGTERM");
  const done = await Promise.race([exited.then(() => true), realSleep(ms).then(() => false)]);
  if (!done) child.kill("SIGKILL");
}
