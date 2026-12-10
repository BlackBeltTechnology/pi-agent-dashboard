// Counts-only triage: baseline located, no diff built, every git call bounded + lock-free.
// See change: redesign-kb-folder-page-and-stale-resolver (test-plan #E25).
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("node:child_process", async (orig) => {
  const real = await orig<typeof import("node:child_process")>();
  return { ...real, execFileSync: vi.fn(real.execFileSync) };
});

import { doxLint } from "../dox.js";
import { buildWorkItems } from "../dox-triage.js";
import { readStaleness } from "../staleness.js";

const spy = vi.mocked(execFileSync);
const sha = (s: string) => createHash("sha256").update(s).digest("hex");
const git = (cwd: string, ...args: string[]) => execFileSync("git", args, { cwd, encoding: "utf8" });

describe("buildWorkItems({ countOnly: true })", () => {
  let repo: string;
  const sf = () => join(repo, ".pi", "dashboard", "kb", "dox-staleness.json");

  beforeAll(() => {
    repo = mkdtempSync(join(tmpdir(), "dox-count-only-"));
    git(repo, "init", "-q");
    git(repo, "config", "user.email", "t@t.t");
    git(repo, "config", "user.name", "t");
    writeFileSync(join(repo, "a.ts"), "export const v = 1;\n");
    writeFileSync(join(repo, "b.ts"), "export const w = 1;\n");
    writeFileSync(
      join(repo, "AGENTS.md"),
      "# DOX\n\n| File | Purpose |\n|------|---------|\n| `a.ts` | Exports v. |\n| `b.ts` | Exports w. |\n",
    );
    git(repo, "add", "-A");
    git(repo, "commit", "-qm", "v1");
    mkdirSync(join(repo, ".pi", "dashboard", "kb"), { recursive: true });
    // a.ts acked at v1 (a baseline commit exists); b.ts acked at a hash no commit has (no baseline).
    writeFileSync(sf(), JSON.stringify({ version: 2, files: { "a.ts": { sha256: sha("export const v = 1;\n") }, "b.ts": { sha256: sha("never committed") } } }));
    writeFileSync(join(repo, "a.ts"), "export const v = 2;\n");
    writeFileSync(join(repo, "b.ts"), "export const w = 2;\n");
    git(repo, "add", "-A");
    git(repo, "commit", "-qm", "v2");
  });
  afterAll(() => rmSync(repo, { recursive: true, force: true }));

  it("sets baselineFound, builds no diff, spawns no `git diff`, and bounds every git call", () => {
    const issues = doxLint({ cwd: repo, stalenessFile: sf() }).issues;
    spy.mockClear();
    const items = buildWorkItems({ cwd: repo, issues, staleness: readStaleness(sf()), countOnly: true });

    expect(items.map((i) => [i.row, i.baselineFound, i.diff])).toEqual([
      ["a.ts", true, ""],
      ["b.ts", false, ""],
    ]);
    const gits = spy.mock.calls.filter(([cmd]) => cmd === "git");
    expect(gits.length).toBeGreaterThan(0);
    expect(gits.some(([, args]) => (args as string[]).includes("diff"))).toBe(false);
    for (const [, , o] of gits) {
      const opts = o as { timeout?: number; env?: NodeJS.ProcessEnv };
      expect(opts.timeout).toBe(5000);
      expect(opts.env?.GIT_OPTIONAL_LOCKS).toBe("0");
    }
  });

  it("without countOnly the same tree still yields a diff (behaviour unchanged)", () => {
    const issues = doxLint({ cwd: repo, stalenessFile: sf() }).issues;
    const items = buildWorkItems({ cwd: repo, issues, staleness: readStaleness(sf()) });
    expect(items.find((i) => i.row === "a.ts")?.diff).toContain("+export const v = 2;");
  });
});
