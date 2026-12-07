// Routing-row lint (test-plan C6, task 9.28). The code plane adds a docs-first row to the root
// AGENTS.md and must state the split against the two kb-doctrine rows it collides with. Those two
// rows live in packages/kb-extension/dox-doctrine.md (out of scope for the codegraph change), so the
// root row carries an explicit override of both instead of editing kb-extension.
// See change: add-codegraph-code-plane.
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const agents = readFileSync(path.join(root, "AGENTS.md"), "utf8");
const row = agents.split("\n").find((l) => l.includes("codegraph_explore") && l.startsWith("- "));

describe("codegraph routing row", () => {
  it("the root AGENTS.md has a codegraph_explore row that also names kb_search for docs", () => {
    expect(row).toBeTruthy();
    expect(row).toMatch(/who calls X/);
    expect(row).toMatch(/blast radius/);
    expect(row).toMatch(/kb_search/);
  });

  it("explicitly overrides BOTH colliding doctrine rows (a: find where a fn lives, b: chase callers)", () => {
    expect(row).toMatch(/find where a fn\/type\/const lives/);
    expect(row).toMatch(/chase imports \/ callers across files/);
  });

  it("no longer sends caller-chasing to rg", () => {
    expect(row).toMatch(/not `rg`, for callers|use `codegraph_explore`, not `rg`/);
  });

  it("the two colliding doctrine rows still live outside this change's scope (kb-extension untouched)", () => {
    const doctrine = readFileSync(path.join(root, "packages/kb-extension/dox-doctrine.md"), "utf8");
    expect(doctrine).toMatch(/find where a fn \/ type \/ const lives/);
    expect(doctrine).toMatch(/chase imports \/ callers across files/);
  });
});
