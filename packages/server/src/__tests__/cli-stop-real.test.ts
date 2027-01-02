/**
 * Real-process `pi-dashboard stop`: a foreign HOME must not kill a live
 * listener; `--force` must; a HOME stops its own dashboard.
 * See change: fix-cli-stop-foreign-home-kill (test-plan X4-X6).
 */
import { type ChildProcess, spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import { killWrapper } from "./helpers/kill-wrapper.js";

const WRAPPER = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../bin/pi-dashboard.mjs");
const REPO_TMP = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../../..");

const delay = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function waitFor(pred: () => boolean | Promise<boolean>, ms: number): Promise<boolean> {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (await pred()) return true;
    await delay(200);
  }
  return false;
}

async function freePort(): Promise<number> {
  return new Promise((res, rej) => {
    const s = net.createServer();
    s.once("error", rej);
    s.listen(0, "127.0.0.1", () => {
      const { port } = s.address() as net.AddressInfo;
      s.close(() => res(port));
    });
  });
}

async function answers(port: number): Promise<boolean> {
  try {
    return (await fetch(`http://127.0.0.1:${port}/api/health`, { signal: AbortSignal.timeout(1000) })).ok;
  } catch {
    return false;
  }
}

const cleanup: Array<() => void> = [];
afterEach(() => {
  while (cleanup.length) cleanup.pop()!();
});

/** A non-dashboard-owned listener answering /api/health with a foreign instanceId. */
async function foreignListener(port: number): Promise<ChildProcess> {
  const child = spawn(
    process.execPath,
    [
      "-e",
      `require("http").createServer((q,r)=>r.end(JSON.stringify({ok:true,pid:process.pid,instanceId:"other"}))).listen(${port},"127.0.0.1")`,
    ],
    { stdio: "ignore" },
  );
  cleanup.push(() => child.kill("SIGKILL"));
  expect(await waitFor(() => answers(port), 10_000)).toBe(true);
  return child;
}

function runStop(home: string, args: string[]) {
  return spawnSync(process.execPath, [WRAPPER, "stop", ...args], {
    env: { ...process.env, HOME: home, USERPROFILE: home },
    encoding: "utf-8",
    timeout: 60_000,
  });
}

function outsideTmpHome(): string {
  const home = fs.mkdtempSync(path.join(REPO_TMP, ".tmp-stop-real-"));
  cleanup.push(() => fs.rmSync(home, { recursive: true, force: true }));
  return home;
}

describe("pi-dashboard stop (real processes)", () => {
  it("X4: foreign HOME leaves a live listener running and says why", async () => {
    const port = await freePort();
    const listener = await foreignListener(port);
    const r = runStop(outsideTmpHome(), ["--port", String(port), "--pi-port", String(port + 1)]);
    expect(r.status).toBe(0);
    expect(r.stdout).toContain(`held by pid ${listener.pid}`);
    expect(r.stdout).toContain("--force");
    expect(await answers(port)).toBe(true);
  }, 90_000);

  it("X5: --force kills the foreign listener and warns", async () => {
    const port = await freePort();
    await foreignListener(port);
    const r = runStop(outsideTmpHome(), ["--port", String(port), "--pi-port", "0", "--force"]); // pi-port 0: --force must never sweep an unrelated P+1;
    expect(r.status).toBe(0);
    expect(r.stdout + r.stderr).toContain("NOT owned by this HOME");
    expect(await waitFor(async () => !(await answers(port)), 6_000)).toBe(true);
  }, 90_000);

  // E2 (review B1): the real entry point, temp HOME, no port flags. A fake `lsof`
  // on PATH records every port the sweep inspects: 8000 (the production default
  // the temp-HOME guard remaps to 0) must never appear, the gateway port must.
  it.skipIf(process.platform === "win32")(
    "E2: `stop` under a temp HOME prints no [isolation] line and never inspects :8000",
    () => {
      const home = fs.mkdtempSync(path.join(os.tmpdir(), "stop-real-e2-"));
      cleanup.push(() => fs.rmSync(home, { recursive: true, force: true }));
      const bin = path.join(home, "fakebin");
      const log = path.join(home, "lsof.log");
      fs.mkdirSync(bin);
      fs.writeFileSync(path.join(bin, "lsof"), `#!/bin/sh\necho "$@" >> "${log}"\n`, { mode: 0o755 });
      const r = spawnSync(process.execPath, [WRAPPER, "stop"], {
        env: { ...process.env, HOME: home, USERPROFILE: home, PATH: `${bin}${path.delimiter}${process.env.PATH}` },
        encoding: "utf-8",
        timeout: 60_000,
      });
      expect(r.status).toBe(0);
      expect(r.stdout + r.stderr).not.toContain("[isolation]");
      const swept = fs.existsSync(log) ? fs.readFileSync(log, "utf-8") : "";
      expect(swept).toContain(":9999 ");
      expect(swept).not.toContain(":8000 ");
      expect(swept).not.toContain(":0 ");
    },
    90_000,
  );

  it("X6: a temp HOME stops its own dashboard", async () => {
    const home = fs.mkdtempSync(path.join(os.tmpdir(), "stop-real-own-"));
    cleanup.push(() => fs.rmSync(home, { recursive: true, force: true }));
    const port = await freePort();
    const proc = spawn(process.execPath, [WRAPPER, "--port", String(port), "--pi-port", String(port + 1), "--no-tunnel"], {
      stdio: "ignore",
      env: { ...process.env, HOME: home, USERPROFILE: home },
    });
    cleanup.push(() => killWrapper(proc));
    expect(await waitFor(() => answers(port), 60_000), `dashboard did not boot on :${port}`).toBe(true);

    const r = runStop(home, ["--port", String(port), "--pi-port", String(port + 1)]);
    expect(r.stdout).not.toContain("not owned by this HOME");
    expect(await waitFor(async () => !(await answers(port)), 6_000)).toBe(true);
  }, 150_000);

  // ── Announced shutdown (X6-X8) ────────────────────────────────────────────
  // See change: fix-cli-control-electron-server (test-plan #X6, #X7, #X8; design D4).

  /** Boot a real dashboard in a fresh temp HOME on free ports; resolves once /api/health answers. */
  async function bootOwnDashboard(prefix: string, config?: Record<string, unknown>) {
    const home = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
    cleanup.push(() => fs.rmSync(home, { recursive: true, force: true }));
    if (config) {
      fs.mkdirSync(path.join(home, ".pi", "dashboard"), { recursive: true });
      fs.writeFileSync(path.join(home, ".pi", "dashboard", "config.json"), JSON.stringify(config));
    }
    const port = await freePort();
    const piPort = await freePort();
    const proc = spawn(process.execPath, [WRAPPER, "--port", String(port), "--pi-port", String(piPort), "--no-tunnel"], {
      stdio: "ignore",
      env: { ...process.env, HOME: home, USERPROFILE: home },
    });
    cleanup.push(() => killWrapper(proc));
    expect(await waitFor(() => answers(port), 60_000), `dashboard did not boot on :${port}`).toBe(true);
    const dash = path.join(home, ".pi", "dashboard");
    const exitIntent = (): string | null => {
      try {
        return JSON.parse(fs.readFileSync(path.join(dash, "boot-state.json"), "utf-8")).exitIntent ?? null;
      } catch {
        return null;
      }
    };
    return { home, port, piPort, dash, proc, exitIntent, args: ["--port", String(port), "--pi-port", String(piPort)] };
  }

  it("X6: stop of an owned server goes through /api/shutdown (intent shutdown), releases the lock and PID file", async () => {
    const t0 = Date.now();
    const d = await bootOwnDashboard("stop-real-x6-");
    const r = runStop(d.home, d.args);
    expect(r.stdout).toContain("Dashboard server stopped");
    expect(await waitFor(async () => !(await answers(d.port)), 5_000)).toBe(true);
    expect(d.exitIntent()).toBe("shutdown");
    // The proper-lockfile hold (`server.lock.lock`) is released and the PID file is
    // removed. `server.lock` / `server.lock.meta.json` persist by design after ANY
    // clean exit (signal path too); the metadata names a dead pid, which every
    // reader (classifier, stop sweep) already treats as stale.
    for (const f of ["server.lock.lock", "server.pid"]) {
      expect(fs.existsSync(path.join(d.dash, f)), f).toBe(false);
    }
    const metaFile = path.join(d.dash, "server.lock.meta.json");
    if (fs.existsSync(metaFile)) {
      const metaPid = JSON.parse(fs.readFileSync(metaFile, "utf-8")).pid as number;
      expect(() => process.kill(metaPid, 0)).toThrow();
    }
    expect(Date.now() - t0).toBeLessThan(150_000);
  }, 150_000);

  it("X7: under requireLocalProof the request is accepted (intent shutdown, not signal)", async () => {
    const d = await bootOwnDashboard("stop-real-x7-", { requireLocalProof: true });
    const r = runStop(d.home, d.args);
    expect(r.stdout).toContain("Dashboard server stopped");
    expect(await waitFor(async () => !(await answers(d.port)), 5_000)).toBe(true);
    expect(d.exitIntent()).toBe("shutdown");
  }, 150_000);

  // POSIX: the bridge dials the unix gateway socket; Windows has no such transport.
  it.skipIf(process.platform === "win32")(
    "X8: connected bridges get server_restarting(shutdown, 60 s quiesce) before the socket closes",
    async () => {
      const { WebSocket } = await import("ws");
      const d = await bootOwnDashboard("stop-real-x8-");
      const sock = path.join(d.dash, `gateway-${d.piPort}.sock`);
      const ws = new WebSocket(`ws+unix://${sock}:/`);
      cleanup.push(() => ws.terminate());
      const frames: Array<Record<string, unknown>> = [];
      ws.on("message", (raw) => {
        try {
          frames.push(JSON.parse(String(raw)));
        } catch {
          /* ignore */
        }
      });
      const closed = new Promise<void>((res) => ws.once("close", () => res()));
      await new Promise<void>((res, rej) => {
        ws.once("open", () => res());
        ws.once("error", rej);
      });
      ws.send(JSON.stringify({ type: "session_register", sessionId: "x8-fake-bridge", cwd: os.tmpdir(), source: "cli" }));
      await delay(1000); // let the gateway register the connection

      const r = runStop(d.home, d.args);
      expect(r.stdout).toContain("Dashboard server stopped");
      await Promise.race([closed, delay(10_000)]);
      const restarting = frames.find((f) => f.type === "server_restarting");
      expect(restarting).toMatchObject({ type: "server_restarting", reason: "shutdown", quiesceMs: 60000 });
      expect(await waitFor(async () => !(await answers(d.port)), 5_000)).toBe(true);
    },
    150_000,
  );
});
