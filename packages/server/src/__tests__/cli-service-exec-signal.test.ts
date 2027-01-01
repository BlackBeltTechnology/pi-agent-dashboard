/**
 * `service exec` signal forwarding against REAL children (the unit half, with a
 * stub child + signal seam, lives in cli-service.test.ts). A real SIGTERM-ignoring
 * child is reaped by SIGKILL after the grace, the lease is released first, and
 * exec exits 137; a reparented descendant is deliberately NOT reaped (non-goal).
 * Real-process member: see vitest.real-process-files.ts.
 * See change: harden-path-and-process-guards (#1103; test-plan #S33, #X19).
 */
import { type ChildProcess, spawn as nodeSpawn } from "node:child_process";
import { EventEmitter } from "node:events";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cmdService } from "../services/cli-service.js";

const posix = process.platform !== "win32";
const alive = (pid: number): boolean => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

function stubFetch(releases: string[]): typeof fetch {
  return (async (url: string | URL | Request) => {
    const leaf = new URL(String(url)).pathname.split("/").pop() as string;
    if (leaf === "release") releases.push(String(Date.now()));
    const data = leaf === "ensure" ? { id: "svc", state: "healthy", leaseId: "L1" } : { ok: true };
    return { status: 200, json: async () => ({ success: true, data }) } as Response;
  }) as typeof fetch;
}

const stray: number[] = [];
afterEach(() => {
  for (const pid of stray.splice(0)) if (alive(pid)) process.kill(pid, "SIGKILL");
});

describe.skipIf(!posix)("exec signal forwarding — real children", () => {
  it("#S33 a SIGTERM-ignoring child is SIGKILLed after the grace, lease released, exit 137", async () => {
    let child: ChildProcess | undefined;
    const releases: string[] = [];
    const source = new EventEmitter();
    const t0 = Date.now();
    const done = cmdService(
      ["exec", "svc", "--", process.execPath, "-e", "process.on('SIGTERM',()=>{});setInterval(()=>{},1e3)"],
      {
        port: 1,
        out: () => {},
        err: () => {},
        fetch: stubFetch(releases),
        signalSource: source,
        spawnChild: ((cmd: string, args: string[], opts: object) => (child = nodeSpawn(cmd, args, opts))) as never,
      },
    );
    await new Promise((r) => setTimeout(r, 500)); // let node install its SIGTERM handler
    const pid = child?.pid as number;
    stray.push(pid);
    expect(alive(pid)).toBe(true);
    source.emit("SIGTERM");
    const code = await done;
    expect(code).toBe(137);
    expect(alive(pid)).toBe(false);
    expect(Date.now() - t0).toBeGreaterThanOrEqual(5000 + 400); // not killed early: full default grace
    expect(releases).toHaveLength(1);
  });

  it("#X19 a reparented descendant is NOT reaped; exec still returns the child's status and releases", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "exec-sig-"));
    const pidFile = path.join(dir, "pid");
    const releases: string[] = [];
    try {
      const code = await cmdService(["exec", "svc", "--", "sh", "-c", `sleep 100 & echo $! > ${pidFile}; exit 3`], {
        port: 1,
        out: () => {},
        err: () => {},
        fetch: stubFetch(releases),
        signalSource: new EventEmitter(),
      });
      expect(code).toBe(3);
      expect(releases).toHaveLength(1);
      const pid = Number(fs.readFileSync(pidFile, "utf8").trim());
      stray.push(pid);
      expect(alive(pid)).toBe(true); // pins the documented non-goal
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});

// See change: add-app-bar-status-slot (D8).
describe("exec --no-start when the lease is lost", () => {
  type Ensure = { state: string; leaseId?: string } | "http-500" | "unreachable";

  /** First `ensure` is healthy (L1); later ones take `answers` in turn (the last repeats). Every beat on L1 is lease-unknown. */
  function scripted(answers: Ensure[]) {
    const ensureBodies: unknown[] = [];
    const beats: string[] = [];
    const json = (status: number, body: object) => ({ status, json: async () => body }) as Response;
    const answerEnsure = (body: unknown): Response => {
      ensureBodies.push(body);
      const answer: Ensure = ensureBodies.length === 1 ? { state: "healthy", leaseId: "L1" } : answers[Math.min(ensureBodies.length - 2, answers.length - 1)];
      if (answer === "unreachable") throw new TypeError("fetch failed");
      if (answer === "http-500") return json(500, { success: false, error: "internal" });
      return json(200, { success: true, data: { id: "obs", ...answer } });
    };
    const fetchImpl = (async (url: string | URL | Request, init?: RequestInit) => {
      const leaf = new URL(String(url)).pathname.split("/").pop() as string;
      const body = JSON.parse(String(init?.body)) as { leaseId?: string };
      if (leaf === "heartbeat") {
        beats.push(body.leaseId as string);
        return body.leaseId === "L1" ? json(404, { success: false, error: "lease-unknown" }) : json(200, { success: true, data: { ok: true } });
      }
      return leaf === "ensure" ? answerEnsure(body) : json(200, { success: true, data: { ok: true } });
    }) as typeof fetch;
    return { fetchImpl, ensureBodies, beats };
  }

  it.skipIf(!posix).each(["stopped", "failed", "unavailable", "not-added"])("#X2 %s: the real child gets SIGTERM; exit is non-zero though the child exits 0", async (state) => {
    const { fetchImpl, ensureBodies } = scripted([{ state }]);
    const err: string[] = [];
    let child: ChildProcess | undefined;
    const ready = "process.on('SIGTERM',()=>process.exit(0));setInterval(()=>{},1e3)";
    const code = await cmdService(["exec", "--no-start", "obs", "--", process.execPath, "-e", ready], {
      port: 1,
      out: () => {},
      err: (s) => err.push(s),
      // Hold the heartbeat verdict until the child had time to install its handler.
      fetch: (async (u: string | URL | Request, i?: RequestInit) => {
        if (ensureBodies.length === 1 && String(u).endsWith("/ensure")) await new Promise((r) => setTimeout(r, 500));
        return fetchImpl(u, i);
      }) as typeof fetch,
      signalSource: new EventEmitter(),
      heartbeatMs: 20,
      spawnChild: ((cmd: string, args: string[], opts: object) => (child = nodeSpawn(cmd, args, opts))) as never,
    });
    stray.push(child?.pid as number);
    expect(code).not.toBe(0);
    expect(child?.exitCode === 0 || child?.signalCode === "SIGTERM").toBe(true);
    expect(err.join()).toContain(state);
    expect(ensureBodies).toEqual([{ noStart: true }, { noStart: true }]); // never a starting call
  });

  it("#X3 blocked, starting, HTTP 500 and unreachable keep the child; the new lease is used afterwards", async () => {
    const { fetchImpl, ensureBodies, beats } = scripted([{ state: "blocked" }, { state: "starting" }, "http-500", "unreachable", { state: "healthy", leaseId: "L2" }]);
    const kill = vi.fn();
    const child = Object.assign(new EventEmitter(), { kill });
    const done = cmdService(["exec", "--no-start", "obs", "--", "x"], {
      port: 1,
      out: () => {},
      err: () => {},
      fetch: fetchImpl,
      signalSource: new EventEmitter(),
      heartbeatMs: 5,
      spawnChild: (() => child) as never,
    });
    await vi.waitFor(() => expect(beats).toContain("L2"), { timeout: 10_000 });
    expect(beats.filter((b) => b === "L1")).toHaveLength(5);
    expect(ensureBodies).toHaveLength(6);
    expect(kill).not.toHaveBeenCalled();
    child.emit("exit", 0, null);
    expect(await done).toBe(0);
  });
});
