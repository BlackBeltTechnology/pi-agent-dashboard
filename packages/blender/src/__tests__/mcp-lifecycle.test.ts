/**
 * MCP-stdio lifecycle seam across all three child kinds: a real Supervisor over the fake Blender host, the
 * fake Sculta child and the fake renderer. Serial gate (E54), idle clocks (E56), shutdown (E57, including
 * the real `runMcpServer` signal / disconnect handlers in a child process) and cancellation by phase (E59).
 *
 * See change: add-sculta-modelling (tasks 3.4, 3.26, 3.27, 3.28, 3.30).
 */
import { type ChildProcess, spawn } from "node:child_process";
import * as fs from "node:fs";
import { createRequire } from "node:module";
import * as path from "node:path";
import * as readline from "node:readline";
import { fileURLToPath, pathToFileURL } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import { resolveLimits } from "../mcp/workspace.js";
import { cleanupAll, type FakeHostConfig, makeHarness, makeRoot, settlesWithin, sleep, tmpDir } from "./helpers/fake-host-kit.js";
import { type RendererStep, rendererKit, validGlb } from "./helpers/fake-renderer-kit.js";
import { isAlive, waitUntil } from "./helpers/mcp-client.js";
import { endAllMcp, startMcp } from "./helpers/mcp-stdio.js";
import { type FakeScultaConfig, nativeScript, scultaKit } from "./helpers/sculta-kit.js";

afterEach(async () => {
  await endAllMcp();
  await cleanupAll();
});

const handoff = (extra: Record<string, unknown> = {}) => ({ files: { "scene.glb": { base64: validGlb().toString("base64") } }, ...extra });

function setup(o: { host?: FakeHostConfig["steps"]; renderer?: RendererStep[]; sculta?: FakeScultaConfig; idleMs?: number } = {}) {
  const h = makeHarness({ steps: o.host ?? [] }, o.idleMs ? { deps: { idleMs: o.idleMs } } : {});
  const sup = h.supervisor();
  const kit = scultaKit({ cfg: o.sculta });
  const rk = rendererKit({ steps: o.renderer });
  const root = makeRoot();
  fs.writeFileSync(path.join(root, "a.glb"), validGlb());
  const mcp = startMcp(sup, root, resolveLimits({}), { sculta: kit.deps(o.idleMs ? { idleMs: o.idleMs } : {}), render: rk.deps() });
  const hostPid = (): number => h.boots()[h.boots().length - 1].pid;
  const childPid = (): number => kit.starts()[kit.starts().length - 1].pid;
  return { h, sup, kit, rk, root, mcp, hostPid, childPid };
}

// The fake renderer kit spawns a `#!/bin/sh` wrapper (shell:false) — POSIX only.
const posixIt = it.skipIf(process.platform === "win32");

describe("E54: serial calls across tools (MCP stdio)", () => {
  posixIt("E54(a)(b)(c): the second call of each pair starts only after the first finished", async () => {
    const s = setup({ host: [{ delayMs: 300 }, {}, {}], renderer: [{ delayMs: 300 }], sculta: { replies: { eval: { delayMs: 300 } } } });
    // (a) two blender_python back to back
    const a1 = s.mcp.callAsync("blender_python", { code: "1" });
    const a2 = s.mcp.callAsync("blender_python", { code: "2" });
    await Promise.all([a1.response, a2.response]);
    const log = s.h.logEntries();
    const sent0 = log.find((e) => e.type === "sent" && e.n === 0)?.t as number;
    expect(log.find((e) => e.type === "op" && e.n === 1)?.t).toBeGreaterThanOrEqual(sent0);
    // (b) render {input} then sculta_eval
    const b1 = s.mcp.callAsync("render", { input: "a.glb", out: "a.png" });
    const b2 = s.mcp.callAsync("sculta_eval", { code: "x" });
    expect((await b1.response).isError).toBe(false);
    await b2.response;
    const rEnd = s.rk.log().find((e) => e.type === "end")?.t as number;
    expect(s.kit.calls()[0].t).toBeGreaterThanOrEqual(rEnd);
    // (c) sculta_eval (300 ms) then blender_scene
    const c1 = s.mcp.callAsync("sculta_eval", { code: "y" });
    const c2 = s.mcp.callAsync("blender_scene", {});
    await Promise.all([c1.response, c2.response]);
    const evalStart = s.kit.calls()[1].t;
    expect(s.h.ops()[2].t).toBeGreaterThanOrEqual(evalStart + 300);
  }, 30_000);
});

describe("E56: idle clocks (MCP stdio)", () => {
  it("E56(a): the Sculta child idles out; the next Sculta result reports sessionReset", async () => {
    const s = setup({ idleMs: 2000 });
    await s.mcp.call("sculta_eval", { code: "x" });
    const pid = s.childPid();
    await sleep(3000);
    expect(isAlive(pid)).toBe(false);
    expect((await s.mcp.call("sculta_eval", { code: "x" })).data.sessionReset).toBe(true);
  }, 20_000);

  it("E56(b): Sculta calls do not hold the Blender clock", async () => {
    const s = setup({ idleMs: 2000 });
    await s.mcp.call("blender_scene", {});
    const host = s.hostPid();
    for (let i = 0; i < 4; i++) {
      await s.mcp.call("sculta_eval", { code: "x" });
      await sleep(1000);
    }
    expect(isAlive(host)).toBe(false);
    expect(isAlive(s.childPid())).toBe(true);
    expect((await s.mcp.call("blender_scene", {})).data.sessionReset).toBe(true);
  }, 20_000);

  posixIt("E56(c): render with input holds neither clock (the Sculta child idles out)", async () => {
    const s = setup({ idleMs: 2000 });
    await s.mcp.call("sculta_eval", { code: "x" });
    const child = s.childPid();
    for (let i = 0; i < 4; i++) {
      expect((await s.mcp.call("render", { input: "a.glb", out: "a.png" })).isError).toBe(false);
      await sleep(1000);
    }
    expect(isAlive(child)).toBe(false);
  }, 20_000);

  posixIt("E56(d): render without input holds the Blender clock", async () => {
    const s = setup({ idleMs: 2000, host: [{}, handoff(), handoff(), handoff(), handoff()] });
    await s.mcp.call("blender_scene", {});
    const host = s.hostPid();
    for (let i = 0; i < 4; i++) {
      expect((await s.mcp.call("render", { out: "a.png" })).isError).toBe(false);
      await sleep(1000);
    }
    expect(isAlive(host)).toBe(true);
  }, 20_000);

  it("E56(e): a 4 s blender_python is not idled out under a 2 s clock", async () => {
    const s = setup({ idleMs: 2000, host: [{ delayMs: 4000 }] });
    const r = await s.mcp.call("blender_python", { code: "x" });
    expect(r.isError).toBe(false);
    expect(r.data.sessionReset).toBe(false);
  }, 20_000);
});

describe("E57: shutdown leaves no process (MCP stdio)", () => {
  posixIt("E57(a) in-process: stdin close kills host, Sculta child and a stalled renderer; renderer first", async () => {
    const s = setup({ renderer: [{ never: true, grandchild: true }] });
    await s.mcp.call("blender_scene", {});
    await s.mcp.call("sculta_eval", { code: "x" });
    const host = s.hostPid();
    const child = s.childPid();
    const pending = s.mcp.callAsync("render", { input: "a.glb", out: "a.png" });
    expect(await waitUntil(() => s.rk.starts().length === 1, 5000)).toBe(true);
    const r = s.rk.starts()[0];
    let rendererAliveAtShutdown: boolean | undefined;
    const orig = s.sup.shutdown.bind(s.sup);
    s.sup.shutdown = async () => {
      await orig();
      rendererAliveAtShutdown = isAlive(r.pid);
    };
    await s.mcp.end();
    expect(rendererAliveAtShutdown).toBe(false);
    expect(await waitUntil(() => ![host, child, r.pid, r.grandchild as number].some(isAlive), 5000)).toBe(true);
    void pending;
  }, 20_000);

  describe.skipIf(process.platform === "win32")("real runMcpServer handlers (child process)", () => {
    const CHILD = fileURLToPath(new URL("./helpers/lifecycle-server-child.ts", import.meta.url));

    function startChild(ipc: boolean) {
      const dir = tmpDir("lifecycle-");
      const root = makeRoot();
      fs.writeFileSync(path.join(root, "a.glb"), validGlb());
      const hostLog = path.join(dir, "host.log");
      const hostCfg = path.join(dir, "host.json");
      fs.writeFileSync(hostCfg, JSON.stringify({ log: hostLog }));
      const kit = scultaKit();
      const scultaBin = path.join(dir, "sculta-bin");
      fs.mkdirSync(scultaBin);
      for (const n of ["sculta", "sculta-mcp"]) fs.writeFileSync(path.join(scultaBin, n), nativeScript(), { mode: 0o755 });
      const rk = rendererKit({ steps: [{ never: true, grandchild: true }] });
      const marker = path.join(dir, "marker.json");
      // Private TMPDIR: the Sculta staging dir (`pi-sculta-staging-*`) lands here, so its removal is observable.
      const tmp = path.join(dir, "tmp");
      fs.mkdirSync(tmp);
      const rendererLog = path.join(rk.dir, "fake-renderer.log");
      const env = { ...rk.env, ...kit.env, SCULTA_BIN: scultaBin, FAKE_HOST_CONFIG: hostCfg, LIFECYCLE_MARKER: marker, LIFECYCLE_RENDERER_LOG: rendererLog, LIFECYCLE_ROOT: root, TMPDIR: tmp };
      const proc: ChildProcess = spawn(process.execPath, ["--import", pathToFileURL(createRequire(import.meta.url).resolve("tsx")).href, CHILD], {
        env,
        stdio: ipc ? ["pipe", "pipe", "pipe", "ipc"] : ["pipe", "pipe", "pipe"],
      });
      const waiters = new Map<number, (m: unknown) => void>();
      readline.createInterface({ input: proc.stdout as NodeJS.ReadableStream }).on("line", (l) => {
        const m = JSON.parse(l) as { id?: number };
        if (typeof m.id === "number") waiters.get(m.id)?.(m);
      });
      let n = 0;
      const call = (name: string, args: unknown): Promise<unknown> =>
        new Promise((resolve) => {
          const id = ++n;
          waiters.set(id, resolve);
          proc.stdin?.write(`${JSON.stringify({ jsonrpc: "2.0", id, method: "tools/call", params: { name, arguments: args } })}\n`);
        });
      const exited = new Promise<void>((r) => proc.once("exit", () => r()));
      const readLog = (f: string): { type: string; pid: number; grandchild?: number }[] =>
        fs.existsSync(f)
          ? fs
              .readFileSync(f, "utf8")
              .split("\n")
              .filter(Boolean)
              .map((l) => JSON.parse(l))
          : [];
      return { proc, call, exited, marker, rk, kit, hostLog, readLog, tmp };
    }

    for (const trigger of ["stdin", "SIGTERM", "SIGINT", "disconnect"] as const) {
      it(`E57(${trigger}): server exits; host, Sculta child and renderer gone ≤ 5 s; Sculta staging removed; renderer killed before supervisor.shutdown resolved`, async () => {
        const c = startChild(trigger === "disconnect");
        try {
          await c.call("blender_scene", {});
          await c.call("sculta_eval", { code: "x" });
          void c.call("render", { input: "a.glb", out: "a.png" });
          expect(await waitUntil(() => c.rk.starts().length === 1, 10_000)).toBe(true);
          const host = c.readLog(c.hostLog).find((e) => e.type === "boot")?.pid as number;
          const child = c.kit.starts()[0].pid;
          const r = c.rk.starts()[0];
          expect([host, child, r.pid].every(isAlive)).toBe(true);
          if (trigger === "stdin") c.proc.stdin?.end();
          else if (trigger === "disconnect") c.proc.disconnect();
          else c.proc.kill(trigger);
          await Promise.race([c.exited, sleep(5000)]);
          expect(c.proc.exitCode !== null || c.proc.signalCode !== null).toBe(true);
          expect(await waitUntil(() => ![host, child, r.pid, r.grandchild as number].some(isAlive), 5000)).toBe(true);
          expect(JSON.parse(fs.readFileSync(c.marker, "utf8")).rendererAlive).toBe(false);
          // The Sculta session is shut down on every trigger: its staging dir is removed.
          expect(fs.readdirSync(c.tmp).filter((n) => n.startsWith("pi-sculta-staging-"))).toEqual([]);
        } finally {
          if (c.proc.exitCode === null && c.proc.signalCode === null) c.proc.kill("SIGKILL");
        }
      }, 40_000);
    }
  });
});

describe("E59: cancellation by phase (MCP stdio)", () => {
  it("E59(a): a queued call that is cancelled never runs and gets no response", async () => {
    const s = setup({ host: [{ delayMs: 800 }, {}] });
    const running = s.mcp.callAsync("blender_python", { code: "1" });
    const queued = s.mcp.callAsync("blender_python", { code: "2" });
    await sleep(100);
    s.mcp.notify("notifications/cancelled", { requestId: queued.id });
    await running.response;
    expect(await settlesWithin(queued.response, 500)).toBe(false);
    expect(s.h.ops()).toHaveLength(1);
  });

  it("E59(b): cancelling sculta_eval kills the child; next Sculta reset true, next Blender false", async () => {
    const s = setup({ sculta: { replies: { eval: [{}, { never: true }, {}] } } });
    await s.mcp.call("blender_scene", {});
    await s.mcp.call("sculta_eval", { code: "x" });
    const pid = s.childPid();
    const c = s.mcp.callAsync("sculta_eval", { code: "stall" });
    expect(await waitUntil(() => s.kit.calls().length === 2, 5000)).toBe(true);
    s.mcp.notify("notifications/cancelled", { requestId: c.id });
    expect(await settlesWithin(c.response, 500)).toBe(false);
    expect(await waitUntil(() => !isAlive(pid), 5000)).toBe(true);
    expect((await s.mcp.call("sculta_eval", { code: "x" })).data.sessionReset).toBe(true);
    expect((await s.mcp.call("blender_scene", {})).data.sessionReset).toBe(false);
  }, 20_000);

  posixIt("E59(c): cancelling a Jolteon final render kills the renderer; next blender_scene false", async () => {
    const s = setup({ renderer: [{ never: true, grandchild: true }] });
    await s.mcp.call("blender_scene", {});
    const c = s.mcp.callAsync("render", { input: "a.glb", out: "a.png", mode: "final" });
    expect(await waitUntil(() => s.rk.starts().length === 1, 5000)).toBe(true);
    s.mcp.notify("notifications/cancelled", { requestId: c.id });
    expect(await settlesWithin(c.response, 500)).toBe(false);
    const r = s.rk.starts()[0];
    expect(await waitUntil(() => !isAlive(r.pid) && !isAlive(r.grandchild as number), 5000)).toBe(true);
    expect((await s.mcp.call("blender_scene", {})).data.sessionReset).toBe(false);
  }, 20_000);

  it("E59(d): cancelling render during its hand-off ends the Blender session; next Blender call true", async () => {
    const s = setup({ host: [{}, { delayMs: 5000 }, {}] });
    await s.mcp.call("blender_scene", {});
    const host = s.hostPid();
    const c = s.mcp.callAsync("render", { out: "a.png" });
    expect(await waitUntil(() => s.h.ops().length === 2, 5000)).toBe(true);
    s.mcp.notify("notifications/cancelled", { requestId: c.id });
    expect(await settlesWithin(c.response, 500)).toBe(false);
    expect(await waitUntil(() => !isAlive(host), 5000)).toBe(true);
    expect(s.rk.starts()).toHaveLength(0);
    expect((await s.mcp.call("blender_scene", {})).data.sessionReset).toBe(true);
  }, 20_000);

  it("E59(e): cancelling blender_python ends the session; next call true", async () => {
    const s = setup({ host: [{}, { delayMs: 5000 }, {}] });
    await s.mcp.call("blender_scene", {});
    const host = s.hostPid();
    const c = s.mcp.callAsync("blender_python", { code: "stall" });
    expect(await waitUntil(() => s.h.ops().length === 2, 5000)).toBe(true);
    s.mcp.notify("notifications/cancelled", { requestId: c.id });
    expect(await settlesWithin(c.response, 500)).toBe(false);
    expect(await waitUntil(() => !isAlive(host), 5000)).toBe(true);
    expect((await s.mcp.call("blender_scene", {})).data.sessionReset).toBe(true);
  }, 20_000);
});

