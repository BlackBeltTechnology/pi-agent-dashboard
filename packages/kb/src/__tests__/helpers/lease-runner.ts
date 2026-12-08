// Real-process lease workers shared by git-scope-lease tests (blocking + budget).
// See change: migrate-budget-assertions (M-kb-02).
import { spawn } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { Fixture } from "./git-fixture.js";

const WORKER = join(import.meta.dirname, "lease-worker.mts");

export function runLeaseWorker(fx: Fixture, role: "sync" | "hang", cwd: string, log: string, leaseSeconds: number) {
  const child = spawn(process.execPath, ["--import", "tsx", WORKER, role, cwd, fx.baseDir, log, String(leaseSeconds)], { env: { ...process.env, HOME: fx.home }, stdio: ["ignore", "pipe", "pipe"] });
  let out = "";
  let err = "";
  child.stdout.on("data", (d) => (out += d));
  child.stderr.on("data", (d) => (err += d));
  const line = () => new Promise<{ pid: number; ms: number; text: string }>((resolve, reject) => {
    const t = setInterval(() => {
      const l = out.split("\n").find((x) => x.startsWith("{"));
      if (l) (clearInterval(t), resolve(JSON.parse(l)));
    }, 25);
    child.on("exit", (code) => code !== 0 && !out.includes("{") && (clearInterval(t), reject(new Error(`worker exited ${code}: ${err}`))));
  });
  const exited = new Promise<number | null>((r) => child.on("exit", (c) => r(c)));
  return { child, line, exited };
}
export const syncLog = (log: string) => (existsSync(log) ? readFileSync(log, "utf8").split("\n").filter(Boolean) : []);
