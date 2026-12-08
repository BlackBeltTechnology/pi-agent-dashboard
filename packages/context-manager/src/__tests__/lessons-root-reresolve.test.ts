// `<root>` is re-resolved on every call (review r5 B2, retrieval spec): a cwd outside a repository falls back to itself, and once
// `git init` makes its parent the toplevel the same cwd resolves to it — for the same session and for a new one. Never a module-lifetime
// cache of a resolved root or fallback. See change: context-manager-kernel (task 8.x).
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { lessonsCount, searchScope } from "../scopes.js";
import { call, useLessonsRig, writeLesson } from "./helpers/lessons-rig.js";

vi.setConfig({ testTimeout: 20_000 });
const rig = useLessonsRig();
const made: string[] = [];
afterEach(() => {
  for (const d of made.splice(0)) rmSync(d, { recursive: true, force: true });
});

describe("B2: root resolution is not cached past its probe", () => {
  it("status from project/subdir before `git init project`, then a lessons search from the same cwd (same and new session) finds project/.pi/lessons", async () => {
    const project = realpathSync(mkdtempSync(join(tmpdir(), "cm-reresolve-")));
    made.push(project);
    const subdir = join(project, "subdir");
    mkdirSync(subdir);
    const projectRig = { ...rig, root: project }; // the lesson lands under the (soon) toplevel
    writeLesson(projectRig, "late.md", "rerootquark lesson");

    // outside a repository the root falls back to the cwd: `subdir/.pi/lessons` does not exist
    const same = {}; // one session for the status and the first search (review r6 nit)
    expect(await lessonsCount(call(rig, same, undefined, subdir))).toEqual({ state: "empty" });
    execFileSync("git", ["init", "-q", "-b", "main"], { cwd: project, env: { ...process.env, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_SYSTEM: "/dev/null" } });

    const r = await searchScope("lessons", { query: "rerootquark" }, call(rig, same, undefined, subdir));
    expect(r.outcome).toBe("ok");
    expect(r.hits.map((h) => h.path)).toEqual(["late.md"]);
    const again = await searchScope("lessons", { query: "rerootquark" }, call(rig, {}, undefined, subdir)); // a new session at the same cwd
    expect(again.hits.map((h) => h.path)).toEqual(["late.md"]);
  });

  it("review r6 B1: a git toplevel ending in whitespace keeps it (only git's newline is stripped)", async () => {
    const parent = realpathSync(mkdtempSync(join(tmpdir(), "cm-trailing-")));
    made.push(parent);
    const spaced = join(parent, "repo "); // the real toplevel ends in a space
    const trimmed = join(parent, "repo"); // the path a `.trim()` would produce: holds a different lesson
    mkdirSync(join(spaced, "subdir"), { recursive: true });
    mkdirSync(trimmed);
    execFileSync("git", ["init", "-q", "-b", "main"], { cwd: spaced, env: { ...process.env, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_SYSTEM: "/dev/null" } });
    writeLesson({ ...rig, root: spaced }, "spaced.md", "spacequark lesson");
    writeLesson({ ...rig, root: trimmed }, "trimmed.md", "spacequark lesson");

    const r = await searchScope("lessons", { query: "spacequark" }, call(rig, {}, undefined, join(spaced, "subdir")));
    expect(r.outcome).toBe("ok");
    expect(r.hits.map((h) => h.path)).toEqual(["spaced.md"]);
  });

  it("review r7 B1: a git toplevel ending in a carriage return keeps it (only the final LF is stripped)", async () => {
    const parent = realpathSync(mkdtempSync(join(tmpdir(), "cm-trailing-cr-")));
    made.push(parent);
    const withCr = join(parent, "repo\r"); // the real toplevel ends in CR (legal on POSIX)
    const trimmed = join(parent, "repo"); // the path a CRLF strip would produce: holds a different lesson
    mkdirSync(join(withCr, "subdir"), { recursive: true });
    mkdirSync(trimmed);
    execFileSync("git", ["init", "-q", "-b", "main"], { cwd: withCr, env: { ...process.env, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_SYSTEM: "/dev/null" } });
    writeLesson({ ...rig, root: withCr }, "cr.md", "crquark lesson");
    writeLesson({ ...rig, root: trimmed }, "trimmed.md", "crquark lesson");

    const r = await searchScope("lessons", { query: "crquark" }, call(rig, {}, undefined, join(withCr, "subdir")));
    expect(r.outcome).toBe("ok");
    expect(r.hits.map((h) => h.path)).toEqual(["cr.md"]);
  });
});
