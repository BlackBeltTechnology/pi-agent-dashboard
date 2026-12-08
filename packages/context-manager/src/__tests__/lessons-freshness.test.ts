// Read-after-write (test-plan #E24, G1): an indexed lessons scope, a write of `<root>/.pi/lessons/new.md`
// containing `zephyrquark` through the kernel's `tool_result` consumer, then an immediate search with no
// sleep: the search runs the pending debounced reindex and finds the file. Exemplar:
// packages/kb-extension/src/__tests__/reindex.test.ts. See change: context-manager-kernel (task 8.3).
import { describe, expect, it, vi } from "vitest";
import { searchScope } from "../scopes.js";
import { kernelExtension } from "./helpers/chassis-fixtures.js";
import { createFakePi } from "./helpers/fake-pi.js";
import { call, useLessonsRig, writeLesson } from "./helpers/lessons-rig.js";

// Real temp repos, workers and builds: generous budget under a loaded machine.
vi.setConfig({ testTimeout: 20_000 });

const rig = useLessonsRig();

describe("E24: read-after-write", () => {
  it("a lesson written through the write tool is found by the very next search", async () => {
    writeLesson(rig, "old.md", "an older lesson about retries");
    const fake = createFakePi({ cwd: rig.root, extensions: [kernelExtension(rig.loadDir)] });
    await fake.start();
    const c = call(rig, fake.ctx.sessionManager);

    const first = await searchScope("lessons", { query: "zephyrquark" }, c); // builds the index
    expect(first.outcome).toBe("ok");
    expect(first.hits).toEqual([]);

    const file = writeLesson(rig, "new.md", "zephyrquark lesson: pin the worker version");
    await fake.toolResult({ toolName: "write", toolCallId: "w1", input: { path: file, content: "x" }, content: [{ type: "text", text: "ok" }], isError: false });
    const r = await searchScope("lessons", { query: "zephyrquark" }, c); // no sleep: the debounce has not fired
    expect(r.outcome).toBe("ok");
    expect(r.hits.map((h) => h.path)).toEqual(["new.md"]);
    expect(fake.errors).toEqual([]);
  });

  it("an `edit` with a path relative to the session cwd is found as well", async () => {
    writeLesson(rig, "old.md", "an older lesson about retries");
    const fake = createFakePi({ cwd: rig.root, extensions: [kernelExtension(rig.loadDir)] });
    await fake.start();
    const c = call(rig, fake.ctx.sessionManager);
    await searchScope("lessons", { query: "zephyrquark" }, c);

    writeLesson(rig, "rel.md", "zephyrquark relative path lesson");
    await fake.toolResult({ toolName: "edit", toolCallId: "e1", input: { path: ".pi/lessons/rel.md" }, content: [{ type: "text", text: "ok" }], isError: false });
    expect((await searchScope("lessons", { query: "zephyrquark" }, c)).hits.map((h) => h.path)).toEqual(["rel.md"]);
  });

  it("a lesson whose file name starts with two dots is still under the lessons root", async () => {
    writeLesson(rig, "old.md", "an older lesson about retries");
    const fake = createFakePi({ cwd: rig.root, extensions: [kernelExtension(rig.loadDir)] });
    await fake.start();
    const c = call(rig, fake.ctx.sessionManager);
    await searchScope("lessons", { query: "zephyrquark" }, c);

    const file = writeLesson(rig, "..dotted.md", "zephyrquark dotted name lesson");
    await fake.toolResult({ toolName: "write", toolCallId: "w2", input: { path: file, content: "x" }, content: [{ type: "text", text: "ok" }], isError: false });
    expect((await searchScope("lessons", { query: "zephyrquark" }, c)).hits.map((h) => h.path)).toEqual(["..dotted.md"]);
  });
});
