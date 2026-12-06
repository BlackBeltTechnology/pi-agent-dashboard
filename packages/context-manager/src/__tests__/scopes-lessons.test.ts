// First use, subdirectory and unconfigured scope (test-plan #E23): a global lesson under a temp HOME, no
// `lessons.db`, a session cwd `<root>/packages/x`. The first lessons search creates
// `<root>/.pi/dashboard/context_manager/lessons.db` and returns `g.md`; nothing is created under
// `packages/x`; an unconfigured scope (`web`, or `lessons` with no root directory) is `empty`, no error.
// Scope-layer half plus the tool-level half: `context_search` over `web` returns the zero-hit text (task 9.10).
// Exemplars: packages/kb/src/__tests__/kb.test.ts, packages/kb-extension/src/__tests__/git-scope-tool.test.ts.
// See change: context-manager-kernel (tasks 8.2, 9.10).
import { existsSync, mkdirSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { REGISTRY_KEY } from "../registry.js";
import { searchScope } from "../scopes.js";
import { kernelExtension } from "./helpers/chassis-fixtures.js";
import { createFakePi } from "./helpers/fake-pi.js";
import { call, useLessonsRig, writeLesson } from "./helpers/lessons-rig.js";

// Real temp repos, workers and builds: generous budget under a loaded machine.
vi.setConfig({ testTimeout: 20_000 });

const rig = useLessonsRig();

describe("E23: first use, subdirectory, unconfigured scope", () => {
  it("builds lessons.db at <root> from a subdirectory cwd and returns the global lesson; web is empty", async () => {
    writeLesson(rig, "g.md", "globalquark lesson: prefer small commits", "global");
    const cwd = join(rig.root, "packages", "x");
    mkdirSync(cwd, { recursive: true });
    expect(existsSync(rig.db)).toBe(false);
    const owner = {};

    const r = await searchScope("lessons", { query: "globalquark" }, call(rig, owner, undefined, cwd));
    expect(r.outcome).toBe("ok");
    expect(r.hits.map((h) => [h.root, h.path])).toEqual([["lessons:global", "g.md"]]);
    expect(existsSync(rig.db)).toBe(true);
    expect(existsSync(join(cwd, ".pi"))).toBe(false); // nothing under packages/x
    expect(readdirSync(join(rig.root, "packages", "x"))).toEqual([]);

    const web = await searchScope("web", { query: "globalquark" }, call(rig, owner, undefined, cwd));
    expect(web).toEqual({ outcome: "empty", hits: [] });
    const sessions = await searchScope("sessions", { query: "globalquark" }, call(rig, owner, undefined, cwd));
    expect(sessions).toEqual({ outcome: "empty", hits: [] });
  });

  it("a scope with no root directory is unconfigured: empty, and no database or directory is created", async () => {
    const r = await searchScope("lessons", { query: "anything" }, call(rig, {}));
    expect(r).toEqual({ outcome: "empty", hits: [] });
    expect(existsSync(join(rig.root, ".pi"))).toBe(false);
  });

  it("E23 tool-level: `context_search` over `web` returns the zero-hit text without error and records `empty`", async () => {
    const fake = createFakePi({ cwd: rig.root, extensions: [kernelExtension(rig.loadDir)] });
    await fake.start();
    const r = (await fake.callTool("context_search", { query: "globalquark", scope: "web" })) as { content: { text: string }[]; details: Record<string, unknown> };
    expect(r.content.map((c) => c.text).join("\n")).toBe("");
    expect(r.details).toMatchObject({ hits: 0, outcomes: { web: "empty" } });
    expect(existsSync(rig.db)).toBe(false);
    delete (globalThis as Record<symbol, unknown>)[REGISTRY_KEY];
  });
});
