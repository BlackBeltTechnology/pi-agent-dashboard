// Lessons search and fetch run in the shared query worker (test-plan #E38, K6.2): kernel + kb-extension, a
// recording wrapper around the real host installed with `setQueryWorkerHost`, `SqliteFtsStore.prototype.search`
// stubbed to throw on the session thread. A `search` and a `fetch` op with `dbPath` = `lessons.db`, both
// `workerOnly` with the session as `owner`; `kb_search` runs on the same host instance; the stub is never
// called; the hits equal `runQuery` run by the test itself on the same db.
// Exemplar: packages/kb/src/__tests__/query-worker-host.test.ts. See change: context-manager-kernel (task 8.4a).
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { queryWorkerHost, runQuery, SqliteFtsStore } from "@blackbelt-technology/pi-dashboard-kb";
import { afterEach, describe, expect, it, vi } from "vitest";
import { REGISTRY_KEY } from "../registry.js";
import { lessonsGet, lessonsSearch } from "../scopes.js";
import { kernelExtension } from "./helpers/chassis-fixtures.js";
import { createFakePi } from "./helpers/fake-pi.js";
import { kbFake } from "./helpers/kb-rig.js";
import { body, call, installRecordingHost, useLessonsRig, writeLesson } from "./helpers/lessons-rig.js";

// Real temp repos, workers and builds: generous budget under a loaded machine.
vi.setConfig({ testTimeout: 20_000 });

const rig = useLessonsRig();
afterEach(() => {
  delete (globalThis as Record<symbol, unknown>)[REGISTRY_KEY];
});

describe("E38: lessons search and fetch run in the shared query worker", () => {
  it("posts workerOnly search/fetch ops for lessons.db with the session as owner; nothing searches on the session thread", async () => {
    mkdirSync(join(rig.root, ".pi", "dashboard"), { recursive: true });
    writeFileSync(join(rig.root, ".pi", "dashboard", "knowledge_base.json"), JSON.stringify({ sources: [{ ref: "docs" }], dbPath: ".pi/dashboard/kb/index.db" }));
    mkdirSync(join(rig.root, "docs"), { recursive: true });
    writeFileSync(join(rig.root, "docs", "guide.md"), `# Guide\n${body("the routingquark guide explains the refresh flow")}\n`);
    writeLesson(rig, "a.md", "routingquark lesson: keep the query off the session thread");

    const host = installRecordingHost();
    const fake = createFakePi({ cwd: rig.root, extensions: [kernelExtension(rig.loadDir), kbFake()] });
    await fake.start();
    const owner = fake.ctx.sessionManager;
    const c = call(rig, owner);
    const search = vi.spyOn(SqliteFtsStore.prototype, "search").mockImplementation(() => {
      throw new Error("search on the session thread");
    });

    const s = await lessonsSearch({ query: "routingquark" }, c);
    const g = await lessonsGet({ ref: "a.md" }, c);
    const kb = (await fake.callTool("kb_search", { query: "routingquark" })) as { content: { text: string }[] };

    expect(s.outcome).toBe("ok");
    expect(s.hits.map((h) => h.path)).toEqual(["a.md"]);
    expect(g.outcome).toBe("ok");
    expect(g.rendered?.found).toBe(true);
    expect(kb.content[0].text).toContain("guide.md");

    const lessonOps = host.rec.run.filter((r) => r.msg.dbPath === rig.db);
    expect(lessonOps.map((r) => r.msg.op)).toEqual(["search", "fetch"]);
    for (const r of lessonOps) {
      expect(r.opts.workerOnly).toBe(true);
      expect(r.opts.owner).toBe(owner);
    }
    // `kb_search` went through the same host instance (its docs db, its own label)
    expect(host.rec.run.some((r) => r.opts.label === "kb_search" && r.msg.dbPath !== rig.db)).toBe(true);
    expect(queryWorkerHost()).toBe(host.host);
    expect(search).not.toHaveBeenCalled();

    // the hits equal `runQuery` run by the test itself on the same lessons.db
    search.mockRestore();
    const store = SqliteFtsStore.openExisting(rig.db);
    expect(store).not.toBeNull();
    try {
      const key = (hits: { root: string; path: string; headingPath: string; chunkId: string; score: number }[]) => hits.map((h) => [h.root, h.path, h.headingPath, h.chunkId, h.score]);
      expect(key(runQuery(store as SqliteFtsStore, lessonOps[0].msg as never) as never)).toEqual(key(s.hits));
      expect(runQuery(store as SqliteFtsStore, lessonOps[1].msg as never)).toEqual(g.rendered);
    } finally {
      store?.close();
    }
  }, 20_000);

  it("a disabled worker gives `failed` with the unavailable line, never an in-process read", async () => {
    writeLesson(rig, "a.md", "routingquark lesson");
    process.env.KB_QUERY_WORKER = "0";
    const search = vi.spyOn(SqliteFtsStore.prototype, "search");
    const r = await lessonsSearch({ query: "routingquark" }, call(rig, {}));
    expect(r).toEqual({ outcome: "failed", hits: [], status: "kb: retrieval unavailable (query worker disabled)" });
    expect(search).not.toHaveBeenCalled();
  });
});
