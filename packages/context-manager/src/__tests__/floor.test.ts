// Abstention semantics of `context_search` (test-plan #E29, K9): relevance is the negated score of a scope's
// first hit (raw or divided by the query-term count); below the scope floor the scope returns no hits, at or
// above it returns its list unchanged; every scope abstaining gives `(no confident match)` / `[]`; floor 0 (the
// default) never abstains. Exemplar: packages/kb-extension/src/__tests__/kb-search-tool.test.ts.
// See change: context-manager-kernel (task 10.1).
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { REGISTRY_KEY } from "../registry.js";
import { useLessonsRig } from "./helpers/lessons-rig.js";
import { resetScopeStubs, scopeStubs } from "./helpers/scope-stubs.js";
import { bootStub, detailsOf, hit, search, textOf } from "./helpers/tool-rig.js";

vi.mock("../scopes.js", async (orig) => (await import("./helpers/scope-stubs.js")).mockScopes(await orig()));

const rig = useLessonsRig();
beforeEach(() => resetScopeStubs());
afterEach(() => {
  delete (globalThis as Record<symbol, unknown>)[REGISTRY_KEY];
});

const NO_MATCH = "(no confident match)";
const V = 4;
const EPS = 0.001;

/** `<root>/.pi/dashboard/context_manager.json` with the given `retrieval.floor` map. */
function writeFloor(floor: Record<string, unknown>): void {
  mkdirSync(join(rig.root, ".pi", "dashboard"), { recursive: true });
  writeFileSync(join(rig.root, ".pi", "dashboard", "context_manager.json"), JSON.stringify({ retrieval: { floor } }));
}

/** Docs list whose first hit has relevance `first` (score `-first`); two weaker hits follow. */
const docsList = (first: number) => [hit("docs", "a.md", { score: -first }), hit("docs", "b.md", { score: -first + 1 }), hit("docs", "c.md", { score: -first + 2 })];
const boot = () => bootStub(rig, () => ({}));

describe("E29: abstention semantics", () => {
  it.each([
    ["v - eps", V - EPS, true],
    ["v", V, false],
    ["v + eps", V + EPS, false],
  ])("raw floor, first-hit relevance %s", async (_name, first, abstains) => {
    writeFloor({ docs: { value: V, norm: "raw" } });
    scopeStubs.docs = () => ({ outcome: "ok", hits: docsList(first) });
    const fake = await boot();
    const control = (await search(fake, { query: "alpha beta gamma", scope: "docs", format: "json" })).content[0].text;

    const text = textOf(await search(fake, { query: "alpha beta gamma", scope: "docs" }));
    const json = textOf(await search(fake, { query: "alpha beta gamma", scope: "docs", format: "json" }));
    if (abstains) {
      expect(text).toBe(NO_MATCH);
      expect(json).toBe("[]");
    } else {
      expect(text).toContain("a.md");
      expect(JSON.parse(json).map((h: { path: string }) => h.path)).toEqual(["a.md", "b.md", "c.md"]); // order and count of the provider's list
      expect(json).toBe(control);
    }
  });

  it("floor 0 and a missing floor never abstain, even for a non-positive relevance", async () => {
    scopeStubs.docs = () => ({ outcome: "ok", hits: docsList(-5) }); // relevance -5
    const fake = await boot();
    const none = textOf(await search(fake, { query: "alpha" }));
    expect(none).toContain("a.md");
    writeFloor({ docs: { value: 0 } });
    expect(textOf(await search(fake, { query: "alpha" }))).toBe(none);
    writeFloor({ docs: { value: 0, norm: "per-term" } });
    expect(textOf(await search(fake, { query: "alpha" }))).toBe(none);
  });

  it("per-term norm divides the relevance by the query-term count", async () => {
    writeFloor({ docs: { value: 1.5, norm: "per-term" } });
    const fake = await boot();
    scopeStubs.docs = () => ({ outcome: "ok", hits: docsList(3) }); // 3 / 2 terms = 1.5: at the floor
    expect(textOf(await search(fake, { query: "alpha beta" }))).toContain("a.md");
    scopeStubs.docs = () => ({ outcome: "ok", hits: docsList(2.9) }); // 1.45: below
    expect(textOf(await search(fake, { query: "alpha beta" }))).toBe(NO_MATCH);
    expect(textOf(await search(fake, { query: "alpha beta gamma delta" }))).toBe(NO_MATCH); // 2.9 / 4: the same hit, more terms
    scopeStubs.docs = () => ({ outcome: "ok", hits: docsList(6) });
    expect(textOf(await search(fake, { query: "alpha beta gamma delta" }))).toContain("a.md"); // 6 / 4 = 1.5
  });

  it("an abstaining scope contributes nothing to a fused page; the others keep their order", async () => {
    writeFloor({ docs: { value: V, norm: "raw" } });
    scopeStubs.docs = () => ({ outcome: "ok", hits: docsList(V - 1) });
    scopeStubs.lessons = () => ({ outcome: "ok", hits: [hit("lessons", "l1.md", { score: -0.1 }), hit("lessons", "l2.md", { score: -0.05 })] }); // lessons floor is 0
    const fake = await boot();
    const r = await search(fake, { query: "alpha", scope: ["docs", "lessons"] });
    const text = textOf(r);
    expect(text).not.toContain("a.md");
    expect(text.indexOf("l1.md")).toBeGreaterThan(-1);
    expect(text.indexOf("l1.md")).toBeLessThan(text.indexOf("l2.md"));
    expect(detailsOf(r).hits).toBe(2);
  });

  it("every requested scope abstaining gives the no-confident-match result (condensed and json)", async () => {
    writeFloor({ docs: { value: V }, lessons: { value: V } });
    scopeStubs.docs = () => ({ outcome: "ok", hits: docsList(V - 1) });
    scopeStubs.lessons = () => ({ outcome: "ok", hits: [hit("lessons", "l1.md", { score: -(V - 2) })] });
    const fake = await boot();
    expect(textOf(await search(fake, { query: "alpha", scope: ["docs", "lessons"] }))).toBe(NO_MATCH);
    expect(textOf(await search(fake, { query: "alpha", scope: ["docs", "lessons"], format: "json" }))).toBe("[]");
    const single = await search(fake, { query: "alpha", scope: "docs" });
    expect(detailsOf(single).hits).toBe(0);
  });

  it("only the first hit decides: a weak first hit abstains even when later hits are strong", async () => {
    writeFloor({ docs: { value: V } });
    scopeStubs.docs = () => ({ outcome: "ok", hits: [hit("docs", "weak.md", { score: -1 }), hit("docs", "strong.md", { score: -9 })] });
    const fake = await boot();
    expect(textOf(await search(fake, { query: "alpha" }))).toBe(NO_MATCH);
  });

  it("a malformed floor value is ignored (default: never abstains)", async () => {
    writeFloor({ docs: { value: "high", norm: "raw" } });
    scopeStubs.docs = () => ({ outcome: "ok", hits: docsList(0.1) });
    const fake = await boot();
    expect(textOf(await search(fake, { query: "alpha" }))).toContain("a.md");
  });

  it("a scope that returned no hits is not an abstention (its own empty rendering)", async () => {
    writeFloor({ docs: { value: V } });
    scopeStubs.docs = () => ({ outcome: "ok", hits: [] });
    const fake = await boot();
    expect(textOf(await search(fake, { query: "alpha" }))).not.toBe(NO_MATCH);
  });
});
