// The git scope's abstention floor in a single-scope request (review B10, K9): ranked hits are carried apart from the
// rendered text, so `scope:"git"` abstains exactly as the fused request does; with the floor off or passing the text and
// details stay `kb_search`'s (byte parity, test-plan #E36); a disabled git scope never ends a JSON response with a
// non-array line. See change: context-manager-kernel (tasks 9.9, 10.4).
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { REGISTRY_KEY } from "../registry.js";
import { bootGit, gitProject } from "./helpers/git-rig.js";
import { useLessonsRig } from "./helpers/lessons-rig.js";
import { detailsOf, kbCall, search, textOf, writeKbConfig } from "./helpers/tool-rig.js";

vi.setConfig({ testTimeout: 30_000 });

const rig = useLessonsRig();
afterEach(() => {
  delete (globalThis as Record<symbol, unknown>)[REGISTRY_KEY];
});

function writeFloor(value: number): void {
  mkdirSync(join(rig.root, ".pi", "dashboard"), { recursive: true });
  writeFileSync(join(rig.root, ".pi", "dashboard", "context_manager.json"), JSON.stringify({ retrieval: { floor: { git: { value } } } }));
}
const withoutOutcomes = (d: Record<string, unknown>): Record<string, unknown> => {
  const { outcomes: _outcomes, scopes: _scopes, latencyMs: _latencyMs, ...rest } = d; // the kernel's own observability keys
  return rest;
};

describe("B10: git-only search applies the git floor", () => {
  it("a floor above the first hit's relevance abstains for scope:git alone (condensed and json), as in fusion", async () => {
    gitProject(rig);
    writeFloor(1e9);
    const fake = await bootGit(rig);
    const condensed = await search(fake, { query: "token", scope: "git" });
    expect(textOf(condensed)).toBe("(no confident match)");
    expect(detailsOf(condensed).scopes.git).toMatchObject({ outcome: "ok", hits: 0, floor: "abstained" });
    const json = await search(fake, { query: "token", scope: "git", format: "json" });
    expect(textOf(json)).toBe("[]");
    const fused = await search(fake, { query: "token", scope: ["docs", "git"] });
    expect(detailsOf(fused).scopes.git).toMatchObject({ hits: 0, floor: "abstained" });
  });

  it("a passing floor keeps kb_search's text and details (condensed and json)", async () => {
    gitProject(rig);
    writeFloor(1e-9);
    const fake = await bootGit(rig);
    for (const format of ["condensed", "json"]) {
      const args = { query: "token", scope: "git", kind: "pr", format };
      const kb = await kbCall(fake, "kb_search", args);
      const ctx = await search(fake, args);
      expect(textOf(kb)).toContain("pr #12");
      expect(textOf(ctx)).toBe(textOf(kb));
      expect(withoutOutcomes(detailsOf(ctx))).toEqual(detailsOf(kb));
    }
  });

  it("a disabled git scope with format json ends with one JSON array", async () => {
    gitProject(rig);
    writeKbConfig(rig.root, ["docs"], { git: { enabled: false } });
    const fake = await bootGit(rig);
    const text = textOf(await search(fake, { query: "token", scope: "git", format: "json" }));
    const last = text.split("\n").pop() as string;
    expect(Array.isArray(JSON.parse(last))).toBe(true);
    expect(text).toContain("git scope disabled");
  });
});
