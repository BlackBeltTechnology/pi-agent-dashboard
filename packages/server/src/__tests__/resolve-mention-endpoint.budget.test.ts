/**
 * Budget lane (`*.budget.test.*`: excluded from blocking runs, collected by the nightly `budget` job; no env
 * gate of its own). P1 warm p95 < 150 ms / P2 cold p95 < 3.5 s for the batch handler over a realistic 200-mention workload.
 * The batch outcomes (status 200, item states) are asserted by the blocking `resolve-mention-endpoint.test.ts`.
 * Spawns `git` through `execFileSync` (outside the real-process predicate).
 * Split from `resolve-mention-endpoint.test.ts`. See change: server-side-file-mention-resolution, migrate-budget-assertions.
 */

import { execFileSync } from "node:child_process";
import fsp from "node:fs/promises";
import path from "node:path";
import type { FastifyInstance } from "fastify";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import * as accessGrants from "../access/access-grants.js";
import { createMentionFuzzyIndex, type MentionFuzzyIndex } from "../lib/mention-fuzzy-index.js";
import { BATCH, type BatchItem, makeApp } from "./helpers/resolve-mention-kit.js";

// Pass-through by default; the case pins no grant by overriding `grantedSubjects`.
vi.mock("../access/access-grants.js", async (orig) => {
  const actual = await orig<typeof import("../access/access-grants.js")>();
  return { ...actual, grantedSubjects: vi.fn(actual.grantedSubjects) };
});

/**
 * Performance (P1 warm, P2 cold): the batch handler over a realistic 200-mention workload sampled from this
 * repo's tracked files — 120 exact, 40 tool-dir, 30 fuzzy-unique, 10 ambiguous. Time is measured end to end
 * through `inject`, which only over-states the handler time.
 */
describe("POST /api/file/resolve-mentions — performance (P1, P2)", () => {
  let repo: string;
  let idx: MentionFuzzyIndex;
  let app: FastifyInstance;
  let items: BatchItem[];

  const p95 = (xs: number[]): number => [...xs].sort((a, b) => a - b)[Math.ceil(xs.length * 0.95) - 1];
  const run = async (): Promise<number> => {
    const t0 = performance.now();
    const res = await app.inject({ method: "POST", url: BATCH, payload: { cwd: repo, items } });
    const ms = performance.now() - t0;
    expect(res.statusCode).toBe(200);
    return ms;
  };

  beforeEach(async () => {
    vi.mocked(accessGrants.grantedSubjects).mockReturnValue([]);
    repo = execFileSync("git", ["rev-parse", "--show-toplevel"], { cwd: __dirname, encoding: "utf8" }).trim();
    repo = await fsp.realpath(repo);
    const tracked = execFileSync("git", ["ls-files", "-z"], { cwd: repo, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 })
      .split("\0")
      .filter((f) => f && /\.(ts|tsx|md|json)$/.test(f));
    const byBase = new Map<string, string[]>();
    for (const f of tracked) byBase.set(path.basename(f), [...(byBase.get(path.basename(f)) ?? []), f]);
    const unique = tracked.filter((f) => byBase.get(path.basename(f))?.length === 1 && f.includes("/"));
    const colliding = [...byBase.entries()].filter(([, v]) => v.length > 1).sort((a, b) => b[1].length - a[1].length);
    const stride = <T,>(xs: T[], n: number): T[] => Array.from({ length: n }, (_, i) => xs[Math.floor((i * xs.length) / n)]);
    const nested = tracked.filter((f) => f.split("/").length >= 3);
    items = [
      ...stride(tracked, 120).map((f) => ({ mention: f })),
      ...stride(nested, 40).map((f) => {
        const parts = f.split("/");
        return { mention: parts.slice(2).join("/"), toolCwd: parts.slice(0, 2).join("/") };
      }),
      ...stride(unique, 30).map((f) => ({ mention: path.basename(f) })),
      ...colliding.slice(0, 10).map(([base]) => ({ mention: base })),
    ];
    expect(items).toHaveLength(200);
    idx = createMentionFuzzyIndex();
    app = makeApp([repo], [], idx);
    await app.ready();
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await app.close();
  });

  it("warm index: p95 < 150 ms over 50 repetitions (P1)", async () => {
    // Wall-clock latency on a shared host is noisy (the suite runs many workers at once): a clean
    // 50-repetition sample must clear the threshold, and up to 3 samples are taken so one contended
    // sample cannot fail the build. A real regression is slow in every sample.
    const samples: number[] = [];
    for (let attempt = 0; attempt < 3; attempt++) {
      // A fresh app per sample: the route's 60/min limiter is per registration.
      if (attempt > 0) {
        await app.close();
        app = makeApp([repo], [], idx);
        await app.ready();
      }
      await run(); // warm the index
      const times: number[] = [];
      for (let i = 0; i < 50; i++) times.push(await run());
      samples.push(p95(times));
      if (samples[samples.length - 1] < 150) break;
    }
    console.info(`[P1] warm p95 per sample (ms): ${samples.map((v) => v.toFixed(1)).join(", ")}`);
    expect(Math.min(...samples)).toBeLessThan(150);
  }, 120_000);

  it("cold index: p95 < 3.5 s over 5 repetitions, including `git ls-files` (P2)", async () => {
    const times: number[] = [];
    for (let i = 0; i < 5; i++) {
      idx.clear();
      times.push(await run());
    }
    const v = p95(times);
    console.info(`[P2] cold p95=${v.toFixed(1)}ms max=${Math.max(...times).toFixed(1)}ms`);
    expect(v).toBeLessThan(3500);
  }, 60_000);
});
