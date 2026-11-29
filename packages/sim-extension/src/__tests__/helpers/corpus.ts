/**
 * Synthetic session corpus for the observation budget tests (test-plan P1–P3).
 * File sizes follow the local corpus measured on 2026-11-29 (6,106 files,
 * 3.46 GB): deciles below, piecewise-linear between them.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";

/** Size deciles p0…p100 (bytes) of the local corpus; p100 capped at p99 ×2 to bound one file. */
export const SIZE_DECILES = [1134, 5910, 15612, 42710, 67249, 139715, 203842, 239343, 416201, 1287618, 15_143_562];

/** Deterministic PRNG (mulberry32). */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function sampleSize(r: () => number): number {
  const x = r() * 10;
  const i = Math.min(9, Math.floor(x));
  const lo = SIZE_DECILES[i];
  const hi = SIZE_DECILES[i + 1];
  return Math.round(lo + (hi - lo) * (x - i));
}

const ERRORS = ["ENOENT: no such file or directory", "Error: Cannot find module 'x'", "TypeError: undefined is not a function", "timeout after 30s", "permission denied"];

/** Write `count` session files for `cwd` under `dir`; returns total bytes. */
export function writeCorpus(dir: string, cwd: string, count: number, seed = 1, startMs = Date.parse("2026-01-01T00:00:00Z")): number {
  mkdirSync(dir, { recursive: true });
  const r = rng(seed);
  let total = 0;
  for (let f = 0; f < count; f++) {
    const size = sampleSize(r);
    const start = new Date(startMs + f * 60_000 * 30);
    const id = `00000000-0000-4000-8000-${String(seed * 1_000_000 + f).padStart(12, "0")}`;
    const parts: string[] = [JSON.stringify({ type: "session", id, cwd, timestamp: start.toISOString(), version: 3 })];
    let bytes = parts[0].length + 1;
    let i = 0;
    while (bytes < size) {
      const at = new Date(start.getTime() + i * 1000).toISOString();
      const cid = `c${i}`;
      const isErr = r() < 0.05;
      const cmd = r() < 0.1 ? "set -o pipefail; npm test 2>&1 | tee /tmp/x" : `ls -la src/${i}`;
      const out = isErr ? ERRORS[Math.floor(r() * ERRORS.length)] : "x".repeat(Math.min(4000, Math.max(20, Math.floor(size / 40))));
      const a = JSON.stringify({ type: "message", id: `a${i}`, timestamp: at, message: { role: "assistant", content: [{ type: "text", text: "working" }, { type: "toolCall", id: cid, name: "bash", arguments: { command: cmd } }] } });
      const t = JSON.stringify({ type: "message", id: `t${i}`, timestamp: at, message: { role: "toolResult", toolCallId: cid, toolName: "bash", isError: isErr, content: [{ type: "text", text: out }] } });
      parts.push(a, t);
      bytes += a.length + t.length + 2;
      i++;
    }
    const name = `${start.toISOString().replace(/:/g, "-").replace(".", "-")}_${id}.jsonl`;
    const body = `${parts.join("\n")}\n`;
    writeFileSync(path.join(dir, name), body);
    total += body.length;
  }
  return total;
}
