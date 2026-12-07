// `context_search` `details` (K11): per-scope hit counts, the per-scope outcome, the floor outcome and latency,
// added beside `kb_search`'s own details (`hits`, flags) and `outcomes`, which stay as they were. A single `git` scope
// keeps the provider's details as they are (byte parity with `kb_search`, test-plan #E36); no scope ran → nothing added.
// See change: context-manager-kernel (task 11.2).
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { REGISTRY_KEY } from "../registry.js";
import { bootGit, gitProject } from "./helpers/git-rig.js";
import { useLessonsRig } from "./helpers/lessons-rig.js";
import { resetScopeStubs, scopeStubs } from "./helpers/scope-stubs.js";
import { bootStub, detailsOf, hit, search } from "./helpers/tool-rig.js";

vi.setConfig({ testTimeout: 30_000 }); // the real git repository of the B6 case

vi.mock("../scopes.js", async (orig) => (await import("./helpers/scope-stubs.js")).mockScopes(await orig()));

const rig = useLessonsRig();
beforeEach(() => resetScopeStubs());
afterEach(() => {
  delete (globalThis as Record<symbol, unknown>)[REGISTRY_KEY];
});

function writeFloor(floor: Record<string, unknown>): void {
  mkdirSync(join(rig.root, ".pi", "dashboard"), { recursive: true });
  writeFileSync(join(rig.root, ".pi", "dashboard", "context_manager.json"), JSON.stringify({ retrieval: { floor } }));
}
const docsList = (first: number) => [hit("docs", "a.md", { score: -first }), hit("docs", "b.md", { score: -first + 1 })];
const boot = () => bootStub(rig, () => ({}));
const isMs = (v: unknown) => typeof v === "number" && Number.isFinite(v) && v >= 0;

describe("context_search details", () => {
  it("a single docs scope: kb_search's keys stay, plus per-scope counts, outcome, floor outcome and latency", async () => {
    scopeStubs.docs = () => ({ outcome: "ok", hits: docsList(5) });
    const d = detailsOf(await search(await boot(), { query: "alpha", scope: "docs" }));
    expect(d.hits).toBe(2);
    expect(d.outcomes).toEqual({ docs: "ok" });
    expect(d.scopes).toEqual({ docs: { outcome: "ok", hits: 2, floor: "off", latencyMs: expect.any(Number) } });
    expect(isMs(d.scopes.docs.latencyMs)).toBe(true);
    expect(isMs(d.latencyMs)).toBe(true);
  });

  it("fused: each scope's count, outcome and floor outcome (abstained, passed, off, n/a); `hits` stays the page length", async () => {
    writeFloor({ docs: { value: 8, norm: "raw" }, lessons: { value: 2, norm: "raw" } });
    scopeStubs.docs = () => ({ outcome: "ok", hits: docsList(5) }); // 5 < 8: abstains
    scopeStubs.lessons = () => ({ outcome: "ok", hits: [hit("lessons", "l.md", { score: -3 })] }); // 3 ≥ 2: passes
    const d = detailsOf(await search(await boot(), { query: "alpha", scope: ["docs", "lessons", "web"] }));
    expect(d.hits).toBe(1);
    expect(d.outcomes).toEqual({ docs: "ok", lessons: "ok", web: "empty" });
    expect(d.scopes.docs).toMatchObject({ outcome: "ok", hits: 0, floor: "abstained" });
    expect(d.scopes.lessons).toMatchObject({ outcome: "ok", hits: 1, floor: "passed" });
    expect(d.scopes.web).toMatchObject({ outcome: "empty", hits: 0, floor: "n/a" });
    expect(Object.keys(d.scopes)).toEqual(["docs", "lessons", "web"]); // request order
    for (const s of Object.values(d.scopes) as { latencyMs: unknown }[]) expect(isMs(s.latencyMs)).toBe(true);
  });

  it("a scope that did not end ok has no floor verdict and no hits", async () => {
    writeFloor({ docs: { value: 8, norm: "raw" } });
    scopeStubs.docs = () => ({ outcome: "timeout", hits: [], status: "kb: query timed out after 60s — index may be oversized; try a narrower query" });
    const d = detailsOf(await search(await boot(), { query: "alpha", scope: "docs" }));
    expect(d.scopes.docs).toMatchObject({ outcome: "timeout", hits: 0, floor: "n/a" });
    expect(d.timedOut).toBe(true); // kb_search's flag is still there
  });

  it("a single condensed git scope with the default floor: the provider's hit count is the telemetry's (review round 4, B6)", async () => {
    gitProject(rig);
    const fake = await bootGit(rig);
    const d = detailsOf(await search(fake, { query: "token", scope: "git" }));
    expect(d.hits).toBeGreaterThan(0);
    expect(d.scopes.git).toMatchObject({ outcome: "ok", hits: d.hits, floor: "n/a" });
  });

  it("an empty query ran no scope: details stay `hits` and `outcomes` only", async () => {
    const d = detailsOf(await search(await boot(), { query: "  ", scope: ["docs", "lessons"] }));
    expect(d).toEqual({ hits: 0, outcomes: { docs: "empty", lessons: "empty" } });
  });
});
