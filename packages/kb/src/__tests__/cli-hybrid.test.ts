// CLI-level behaviour of `kb embed` and `kb search --hybrid` — change: add-omni-embedding-retrieval.
// test-plan #E17 (no omni → untouched lexical CLI), #E20 (--hybrid with DEFAULTS, config unchanged),
// #X1 (CLI exit 0 + stderr reason), #X2 (timeout bound on the real CLI), #X6 (corrupt .vec.db).
// cli.ts runs main() on import, so it is spawned (async: the fake sidecar lives in this process).
import { readFileSync, rmSync, writeFileSync, existsSync, statSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { DEFAULTS } from "../config.js";
import { sidecarConfigHash } from "../embedder.js";
import { searchOptsFromConfig } from "../search-opts.js";
import { SqliteFtsStore } from "../sqlite-store.js";
import { FIXTURE_QUERIES, startFakeSidecar, type FakeSidecar } from "./helpers/omni-fixtures.js";
import { MODEL, runCli, seedVectorPlane, setupCliProject, writeCfgFile } from "./helpers/cli-hybrid-fixture.js";

let proj: string;
let home: string;
let stateDir: string;
let dbPath: string;
let cfgPath: string;
let sc: FakeSidecar | undefined;

const cli = (args: string[], env: Record<string, string> = {}) => runCli({ proj, home, stateDir, dbPath, cfgPath }, args, env);
const writeCfg = (omni?: object) => writeCfgFile(cfgPath, omni);
const seedPlane = () => seedVectorPlane(dbPath);

beforeAll(async () => {
  ({ proj, home, stateDir, dbPath, cfgPath } = await setupCliProject());
}, 60_000);
afterAll(async () => {
  await sc?.close();
  rmSync(proj, { recursive: true, force: true });
  rmSync(home, { recursive: true, force: true });
});

describe("kb search without omni (E17)", () => {
  it("a config with no omni block: --json output equals the lexical store's, no vector file is created, nothing is spawned", async () => {
    writeCfg();
    const fts = new SqliteFtsStore(dbPath);
    for (const q of FIXTURE_QUERIES.slice(0, 3)) {
      const r = await cli(["search", q, "--no-reindex", "--json", "--limit", "5"]);
      expect(r.status, r.stderr).toBe(0);
      expect(r.stderr).not.toContain("dense:");
      expect(JSON.parse(r.stdout)).toEqual(JSON.parse(JSON.stringify(fts.search(q, { limit: 5, ...lexOpts() }))));
    }
    fts.close();
    expect(existsSync(`${dbPath}.vec.db`)).toBe(false);
    expect(existsSync(stateDir)).toBe(false);
  }, 60_000);
});

/** Mirror of the options `kb search` derives for an unconfigured project (defaults). */
function lexOpts() {
  return searchOptsFromConfig(DEFAULTS, { sources: [{ id: "docs", dir: join(proj, "docs"), priority: 0 }] });
}

describe("kb search --hybrid", () => {
  it("E20: with no omni block, --hybrid runs with DEFAULTS (one embed call) and leaves the config file untouched", async () => {
    writeCfg();
    await seedPlane();
    sc = await startFakeSidecar({ model: MODEL, dim: 32 });
    sc.publish(stateDir, { configHash: sidecarConfigHash(MODEL, []) });
    const cfgBefore = readFileSync(cfgPath, "utf8");
    const mtime = statSync(cfgPath).mtimeMs;
    const r = await cli(["search", "tunnel gateway", "--hybrid", "--no-reindex"]);
    expect(r.status, r.stderr).toBe(0);
    expect(r.stderr).toMatch(/dense: ok \(\d+ candidates\)/);
    expect(sc.embedCalls).toBe(1);
    expect(readFileSync(cfgPath, "utf8")).toBe(cfgBefore);
    expect(statSync(cfgPath).mtimeMs).toBe(mtime);
    await sc.close();
    sc = undefined;
  }, 60_000);

  it("X1: sidecar port closed → lexical page, exit 0, stderr `dense: fallback:unreachable`", async () => {
    writeCfg();
    await seedPlane();
    const dead = await startFakeSidecar({ model: MODEL, dim: 32 });
    dead.publish(stateDir, { configHash: sidecarConfigHash(MODEL, []) });
    await dead.close(); // pid in the state file is this (live) test process; the port is closed
    const lexical = await cli(["search", "tunnel gateway", "--no-reindex", "--json"]);
    const r = await cli(["search", "tunnel gateway", "--hybrid", "--no-reindex", "--json"]);
    expect(r.status).toBe(0);
    expect(r.stderr).toContain("dense: fallback:unreachable");
    expect(r.stdout).toBe(lexical.stdout);
  }, 60_000);

  it("X2: a 5 s embed is cut at omni.queryTimeoutMs; the CLI returns the lexical page with fallback:timeout", async () => {
    writeCfg({ queryTimeoutMs: 400 });
    await seedPlane();
    sc = await startFakeSidecar({ model: MODEL, dim: 32, embedDelayMs: 5000 });
    sc.publish(stateDir, { configHash: sidecarConfigHash(MODEL, []) });
    const lexical = await cli(["search", "tunnel gateway", "--no-reindex", "--json"]);
    const r = await cli(["search", "tunnel gateway", "--hybrid", "--no-reindex", "--json"]);
    expect(r.status).toBe(0);
    expect(r.stderr).toContain("dense: fallback:timeout");
    expect(r.stdout).toBe(lexical.stdout);
    // The bound (timeout + 500 ms + spawn jitter) lives in cli-hybrid.budget.test.ts.
    await sc.close();
    sc = undefined;
  }, 60_000);

  it("X6: a corrupt vector file → search returns the lexical page (fallback:vector-plane); `kb embed` exits ≠ 0 naming the file", async () => {
    writeCfg();
    const bad = `${dbPath}.vec.db`;
    rmSync(bad, { force: true });
    rmSync(`${bad}-wal`, { force: true });
    rmSync(`${bad}-shm`, { force: true });
    writeFileSync(bad, Buffer.from(Array.from({ length: 8192 }, (_, i) => (i * 131 + 7) % 256)));
    const lexical = await cli(["search", "tunnel gateway", "--no-reindex", "--json"]);
    const s = await cli(["search", "tunnel gateway", "--hybrid", "--no-reindex", "--json"]);
    expect(s.status).toBe(0);
    expect(s.stderr).toContain("dense: fallback:vector-plane");
    expect(s.stdout).toBe(lexical.stdout);
    const e = await cli(["embed", "--no-reindex"]);
    expect(e.status).not.toBe(0);
    expect(e.stderr).toContain(bad);
    rmSync(bad, { force: true });
  }, 60_000);
});
