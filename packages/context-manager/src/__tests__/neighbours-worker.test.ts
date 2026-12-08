// Docs neighbours run in the shared query worker (test-plan #E51, K4, K6.2): kernel + kb-extension, a recording
// wrapper around the real host installed with `setQueryWorkerHost`, `SqliteFtsStore.prototype.neighbors` stubbed
// to throw on the session thread. `context_get {ref, neighbors}` posts one `fetch` op with a
// `neighbors: {ref, section?, depth, fsSources, cwd}` variant on the docs db, `workerOnly`, the session as `owner`; the stub is never
// called by the kernel; each result equals `kb_neighbors`' nodes, and `kb_neighbors` posts nothing to the host.
// Exemplars: packages/kb/src/__tests__/query-worker-host.test.ts, lessons-worker.test.ts (E38).
// See change: context-manager-kernel (task 9.9i).
import { join } from "node:path";
import { SqliteFtsStore } from "@blackbelt-technology/pi-dashboard-kb";
import { afterEach, describe, expect, it, vi } from "vitest";
import { REGISTRY_KEY } from "../registry.js";
import { installRecordingHost, useLessonsRig } from "./helpers/lessons-rig.js";
import { bootReal, detailsOf, get, kbCall, textOf, writeDoc, writeKbConfig } from "./helpers/tool-rig.js";

vi.setConfig({ testTimeout: 30_000 });

const rig = useLessonsRig();
afterEach(() => {
  delete (globalThis as Record<symbol, unknown>)[REGISTRY_KEY];
});

describe("E51: docs neighbours route through the worker", () => {
  it("two workerOnly fetch ops with a neighbors variant on the docs db, owner = the session; the session-thread stub is never called by the kernel; results equal kb_neighbors'", async () => {
    writeKbConfig(rig.root, ["docs"]);
    writeDoc(rig.root, "docs/a.md", "Alpha", { Intro: "the intro section of alpha [see b](b.md)", Usage: "the usage section of alpha" });
    writeDoc(rig.root, "docs/b.md", "Beta", { Other: "another doc [back to a](a.md)" });
    const host = installRecordingHost();
    const fake = await bootReal(rig);
    const owner = fake.ctx.sessionManager;
    await kbCall(fake, "kb_search", { query: "alpha" }); // the docs index is built and fresh
    host.rec.run.length = 0;

    const neighbors = vi.spyOn(SqliteFtsStore.prototype, "neighbors").mockImplementation(() => {
      throw new Error("neighbors on the session thread");
    });
    const file = await get(fake, { ref: "a.md", neighbors: 1 });
    const heading = "Alpha > Usage";
    const section = await get(fake, { ref: "a.md", section: heading, neighbors: 2 });
    expect(neighbors).not.toHaveBeenCalled();

    const docsDb = join(rig.root, ".pi", "dashboard", "kb", "index.db");
    const fetches = host.rec.run.filter((r) => r.msg.op === "fetch");
    expect(host.rec.run).toHaveLength(2);
    // the ref (+ section) goes to the worker, which resolves it like a normal fetch before reading the graph
    expect(fetches.map((r) => r.msg.neighbors)).toMatchObject([
      { ref: "a.md", depth: 1 },
      { ref: "a.md", section: heading, depth: 2 },
    ]);
    for (const r of fetches) {
      expect(r.msg.dbPath).toBe(docsDb);
      expect(r.opts.workerOnly).toBe(true);
      expect(r.opts.owner).toBe(owner);
    }

    // `kb_neighbors` (session thread) gives the same nodes and posts nothing to the host
    neighbors.mockRestore();
    host.rec.run.length = 0;
    const fileRef = await kbCall(fake, "kb_neighbors", { node: "a.md", depth: 1 });
    const sectionRef = await kbCall(fake, "kb_neighbors", { node: `a.md#${heading}`, depth: 2 });
    expect(host.rec.run).toHaveLength(0);
    expect(JSON.parse(textOf(file))).toEqual(JSON.parse(textOf(fileRef)));
    expect(JSON.parse(textOf(section))).toEqual(JSON.parse(textOf(sectionRef)));
    expect(textOf(file)).toBe(textOf(fileRef));
    expect(textOf(section)).toBe(textOf(sectionRef));
    expect(JSON.parse(textOf(file)).length).toBeGreaterThan(0);
    expect(detailsOf(file).nodes).toBe(JSON.parse(textOf(file)).length);
  });
});
