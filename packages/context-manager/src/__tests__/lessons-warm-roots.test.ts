// Warm reads notice a lessons root that appeared or vanished (review round 3, B4, K6.1/K6.2): `context_get` neighbours
// in a session that already walked the roots reconciles first (drops the removed root's rows, refreshes the survivor's
// graph) instead of answering from the removed root's links; the check is a stat of the root directories, not a walk.
// The kb-side deletion routes are packages/kb's drop-root-shared-path. See change: context-manager-kernel (task 8.2).
import { rmSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { REGISTRY_KEY } from "../registry.js";
import { useLessonsRig, writeLesson } from "./helpers/lessons-rig.js";
import { bootReal, get, textOf } from "./helpers/tool-rig.js";

vi.setConfig({ testTimeout: 30_000 });

const rig = useLessonsRig();
afterEach(() => {
  delete (globalThis as Record<symbol, unknown>)[REGISTRY_KEY];
});
/** The neighbours of `shared.md` as seen through one root's qualified ref (each root keeps its own links, review round 4). */
const names = async (fake: Awaited<ReturnType<typeof bootReal>>, root: "project" | "global" = "project"): Promise<string[]> =>
  JSON.parse(textOf(await get(fake, { scope: "lessons", ref: `lessons:${root}:shared.md`, neighbors: 1 }))).map((n: { name: string }) => n.name);

describe("B4: a warm session reconciles a removed lessons root before it answers", () => {
  it("neighbours of a path the two roots share: the survivor's links after the other root's directory is removed, in the same session", async () => {
    process.env.KB_FRESHNESS_BUDGET_MS = "20000";
    writeLesson(rig, "shared.md", "project copy links [p](only-project.md)");
    writeLesson(rig, "shared.md", "global copy links [g](only-global.md)", "global"); // the global root walks last
    const fake = await bootReal(rig);
    await get(fake, { scope: "lessons", ref: "shared.md" }); // the session's first pass indexes both roots
    expect(await names(fake, "global")).toContain("only-global.md");
    expect(await names(fake)).toEqual(expect.arrayContaining(["only-project.md"]));

    rmSync(join(rig.home, ".pi", "agent", "lessons"), { recursive: true }); // vanishes mid-session
    const after = await names(fake);
    expect(after).toContain("only-project.md");
    expect(after).not.toContain("only-global.md");
  });

  it("only the global copy of a shared path is deleted (the project root is walked first): the first read after the reindex returns the project's links (round 4, B3)", async () => {
    process.env.KB_FRESHNESS_BUDGET_MS = "20000";
    writeLesson(rig, "shared.md", "project copy links [p](only-project.md)");
    const globalShared = writeLesson(rig, "shared.md", "global copy links [g](only-global.md)", "global"); // the global root walks last
    writeLesson(rig, "other.md", "global copy of another lesson", "global"); // the root itself stays
    const fake = await bootReal(rig);
    await get(fake, { scope: "lessons", ref: "shared.md" });
    expect(await names(fake, "global")).toContain("only-global.md");

    rmSync(globalShared); // only this file goes; the project is walked BEFORE global's deletion sweep runs
    const trigger = writeLesson(rig, "trigger.md", "a write that makes the next read reindex");
    await fake.toolResult({ toolName: "write", toolCallId: "w1", input: { path: trigger, content: "x" }, content: [{ type: "text", text: "ok" }], isError: false });
    const after = await names(fake); // the first read after the reindex
    expect(after).toContain("only-project.md");
    expect(after).not.toContain("only-global.md");
  });

  it("a root that appears mid-session is indexed before the next read answers", async () => {
    process.env.KB_FRESHNESS_BUDGET_MS = "20000";
    writeLesson(rig, "shared.md", "project copy links [p](only-project.md)");
    const fake = await bootReal(rig);
    await get(fake, { scope: "lessons", ref: "shared.md" });
    expect(await names(fake)).not.toContain("only-global.md");

    writeLesson(rig, "shared.md", "global copy links [g](only-global.md)", "global"); // the second root appears
    expect(await names(fake, "global")).toContain("only-global.md");
    expect(await names(fake)).toContain("only-project.md");
  });
});
