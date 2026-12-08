// Child-capped runner for the proximity performance cases (blocking + budget files).
// See change: migrate-budget-assertions (M-kb-04..06); bound-kb-proximity-search.
import { spawn } from "node:child_process";
import { join } from "node:path";

const CHILD = join(import.meta.dirname, "proximity-perf-child.mts");
export const CAP_MS = 45_000;

export function runChild(mode: "delta" | "search" | "pool"): Promise<any> {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, ["--import", "tsx", CHILD, mode], { stdio: ["ignore", "pipe", "pipe"] });
    let out = "";
    let err = "";
    child.stdout.on("data", (d) => (out += d));
    child.stderr.on("data", (d) => (err += d));
    const cap = setTimeout(() => child.kill("SIGKILL"), CAP_MS);
    child.on("close", (code, signal) => { // after stdio drained, unlike "exit"
      clearTimeout(cap);
      const line = out.split("\n").find((l) => l.startsWith("{"));
      if (signal === "SIGKILL") return reject(new Error(`child killed by the ${CAP_MS} ms cap (proximity search did not finish)`));
      if (code !== 0 || !line) return reject(new Error(`child exited ${code}: ${err}`));
      resolve(JSON.parse(line));
    });
  });
}
export const closedForm = (k: number) => -Math.max(0, 2 - (k - 1) / 20);
