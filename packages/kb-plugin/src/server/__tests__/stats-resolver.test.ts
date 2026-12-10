// @vitest-environment node
/**
 * `GET /api/kb/stats`: `staleCount` converges to the triage count, recomputes are single-flight and rate-limited,
 * and `resolver` reports a running stale-row resolver.
 * Folded from openspec/changes/redesign-kb-folder-page-and-stale-resolver/test-plan.md: #E26 #E27 #E28.
 * Exemplar: kb-routes.test.ts.
 */
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { buildStaleApp, type StaleApp } from "./helpers/stale-harness.js";

const roots: string[] = [];
const apps: StaleApp[] = [];
afterEach(async () => {
  for (const a of apps.splice(0)) await a.app.close();
  for (const r of roots.splice(0)) rmSync(r, { recursive: true, force: true });
});
const build = (o: Parameters<typeof buildStaleApp>[0]): StaleApp => {
  const a = buildStaleApp(o);
  apps.push(a);
  return a;
};
const sha = (s: string) => createHash("sha256").update(s).digest("hex");

/** A folder whose staleness file acknowledges `n` source files at a hash they no longer have. */
function driftedFolder(n: number): { cwd: string; drift(more: number): void } {
  const cwd = realpathSync(mkdtempSync(join(tmpdir(), "kb-stats-stale-")));
  roots.push(cwd);
  const files: Record<string, { sha256: string }> = {};
  const add = (from: number, to: number) => {
    for (let i = from; i < to; i++) {
      writeFileSync(join(cwd, `f${i}.ts`), `export const v = ${i};\n`);
      files[`f${i}.ts`] = { sha256: sha(`old ${i}`) };
    }
    mkdirSync(join(cwd, ".pi", "dashboard", "kb"), { recursive: true });
    writeFileSync(join(cwd, ".pi", "dashboard", "kb", "dox-staleness.json"), JSON.stringify({ version: 2, files }));
  };
  add(0, n);
  let have = n;
  return {
    cwd,
    drift: (more) => {
      add(have, have + more);
      have += more;
    },
  };
}

describe("E26 the badge equals the triage count while the cache is valid", () => {
  it("staleCount is 37 with 46 drifted records, and no other stats field changes", async () => {
    const { cwd } = driftedFolder(46);
    const h = build({ known: [cwd] }); // triage stub: stale 37
    await h.getSummary(cwd);
    const body = (await h.getStats(cwd)).json();
    expect(body).toEqual({ files: 0, chunks: 0, indexed: false, staleCount: 37, folderMissing: false, sourceCount: 0, indexing: false, jobStatus: "idle" });
    expect(h.run).toHaveBeenCalledTimes(1);
  });

  it("without a computed summary it serves the drifted-record count and starts one background recompute", async () => {
    const { cwd } = driftedFolder(46);
    const h = build({ known: [cwd] });
    expect(((await h.getStats(cwd)).json() as { staleCount: number }).staleCount).toBe(46);
    expect(h.run).toHaveBeenCalledTimes(1);
  });
});

describe("E27 stale-while-revalidate with one recompute", () => {
  it("a drift after the cache: first poll returns the last good 37 and starts one recompute, the second starts none", async () => {
    const { cwd, drift } = driftedFolder(46);
    let release!: (c: { stale: number; withDiff: number; noBaseline: number; agentsFiles: number }) => void;
    const h = build({ known: [cwd] });
    await h.getSummary(cwd); // 37 cached
    drift(1);
    h.run.mockImplementationOnce(() => new Promise((r) => (release = r)));
    const first = (await h.getStats(cwd)).json() as { staleCount: number };
    const second = (await h.getStats(cwd)).json() as { staleCount: number };
    expect(first.staleCount).toBe(37);
    expect(second.staleCount).toBe(37);
    expect(h.run).toHaveBeenCalledTimes(2); // the summary + exactly one recompute
    release({ stale: 38, withDiff: 37, noBaseline: 1, agentsFiles: 14 });
    await new Promise((r) => setTimeout(r, 20));
    expect(((await h.getStats(cwd)).json() as { staleCount: number }).staleCount).toBe(38);
    expect(h.run).toHaveBeenCalledTimes(2);
  });
});

describe("E28 resolver state", () => {
  it("a connected streaming resolver session reports resolver {running:true, sessionId}", async () => {
    const { cwd } = driftedFolder(1);
    const h = build({ known: [cwd] });
    h.addResolverSession({ id: "s-kb", cwd, status: "streaming" });
    expect(((await h.getStats(cwd)).json() as { resolver?: unknown }).resolver).toEqual({ running: true, sessionId: "s-kb" });
  });

  it("no resolver → the field is absent; an unresolved reservation reports running without an id", async () => {
    const { cwd } = driftedFolder(1);
    const h = build({ known: [cwd] });
    expect((await h.getStats(cwd)).json()).not.toHaveProperty("resolver");
    expect(h.tracker.reserve(cwd).ok).toBe(true);
    expect(((await h.getStats(cwd)).json() as { resolver?: unknown }).resolver).toEqual({ running: true });
  });
});
