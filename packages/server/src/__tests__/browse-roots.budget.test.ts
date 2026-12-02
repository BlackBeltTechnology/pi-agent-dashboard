/**
 * Budget lane (`*.budget.test.*`: excluded from blocking runs by `BUDGET_TEST_EXCLUDE`, collected when the
 * nightly `budget` job sets RUN_BUDGET_TESTS=1; no env gate of its own).
 *
 * T.96 — shared-root recompute p95 < 5 ms. Moved from `browse-roots.test.ts`.
 * See change: migrate-budget-assertions.
 */
import fsp from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { type BrowseRootSources, resolveBrowseRoots } from "../lib/browse-roots.js";

let tmp: string;
let home: string;
let env: { homedir: string; env: NodeJS.ProcessEnv };

const none = (): readonly string[] => [];
const src = (over: Partial<BrowseRootSources> = {}): BrowseRootSources => ({
  pinned: none, sessionCwds: none, workspaceFolders: none, worktreeRoots: none, projectGrants: none, ...over,
});
const mk = async (...parts: string[]) => {
  const p = path.join(tmp, ...parts);
  await fsp.mkdir(p, { recursive: true });
  return p;
};

beforeEach(async () => {
  tmp = await fsp.realpath(await fsp.mkdtemp(path.join(os.tmpdir(), "browse-roots-")));
  home = await mk("home");
  env = {
    homedir: home,
    // Windows profile roots follow LOCALAPPDATA / APPDATA: keep them inside the temp home.
    env: { ...process.env, LOCALAPPDATA: path.join(home, "AppData", "Local"), APPDATA: path.join(home, "AppData", "Roaming") },
  };
});
afterEach(() => fsp.rm(tmp, { recursive: true, force: true }));

describe("T.96 shared-root recompute with 50 pinned folders", () => {
  it("p95 < 5 ms per request over 1000 requests (best of 3 batches)", async () => {
    const dirs = await Promise.all(Array.from({ length: 50 }, (_, i) => mk("pins", `p${i}`)));
    const s = src({ pinned: () => dirs });
    await resolveBrowseRoots(s, env);
    const batch = async (): Promise<number> => {
      const t: number[] = [];
      for (let i = 0; i < 1000; i++) {
        const a = performance.now();
        await resolveBrowseRoots(s, env);
        t.push(performance.now() - a);
      }
      t.sort((x, y) => x - y);
      return t[Math.floor(t.length * 0.95)];
    };
    expect(Math.min(await batch(), await batch(), await batch())).toBeLessThan(5);
  }, 60_000);
});
