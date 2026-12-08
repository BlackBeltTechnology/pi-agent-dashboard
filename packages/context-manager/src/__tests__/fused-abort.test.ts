// Stop on the real worker (test-plan #X5, K7): the real shared worker with a blocking variant for the docs db;
// the lessons and git requests queue behind it. Aborting the tool `signal` while `context_search
// {scope:[docs,lessons,git]}` waits returns the cancelled line before docs is released, `outcomes` cancelled for
// all three, the queued requests never reach the worker, every request carries the same signal, and the next call
// succeeds on a fresh worker. Mixed run: the block is on the lessons db, docs already returned hits.
// Exemplars: packages/kb/src/__tests__/query-worker-host.test.ts, query-worker-tools.test.ts.
// The abort-to-resolution time bound (< 2 s) lives in fused-abort.budget.test.ts; the shared rig is helpers/fused-abort-rig.ts.
// See change: context-manager-kernel (task 9.9b).
import { writeFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { CANCELLED, SCOPES, useFusedAbortRig } from "./helpers/fused-abort-rig.js";
import { sleep } from "./helpers/lessons-rig.js";
import { detailsOf, search, textOf } from "./helpers/tool-rig.js";

vi.setConfig({ testTimeout: 60_000 });

const { logged, setup, until } = useFusedAbortRig();

describe("X5: Stop during real worker-backed fusion", () => {
  it.each(["condensed", "json"])("(%s) abort while docs is blocked: cancelled before the release, queued requests never reach the worker, the next call works on a fresh worker", async (format) => {
    const { fake, rec, release } = await setup("docs");
    const ac = new AbortController();
    const call = search(fake, { query: "token", scope: SCOPES, kind: "pr", format }, ac.signal);
    await until(() => rec.rec.run.length === 3);
    await sleep(100);
    expect(logged().map((l) => l.op)).toEqual(["search"]); // only the blocked docs request reached the worker
    const blockedThread = logged()[0].threadId;

    ac.abort();
    const r = await call; // resolves while the worker is still blocked: nothing was released
    expect(textOf(r)).toBe(format === "json" ? `${CANCELLED}\n[]` : CANCELLED);
    expect(detailsOf(r)).toMatchObject({ hits: 0, aborted: true, outcomes: { docs: "cancelled", lessons: "cancelled", git: "cancelled" } });
    for (const run of rec.rec.run) expect(run.opts.signal).toBe(ac.signal);
    expect(rec.rec.run.map((x) => x.msg.op)).toEqual(["search", "search", "search"]);

    writeFileSync(release, ""); // release the abandoned worker; the queued requests must still not run
    await sleep(500);
    expect(logged().map((l) => l.op)).toEqual(["search"]);

    const next = await search(fake, { query: "token", scope: SCOPES, kind: "pr" });
    expect(detailsOf(next).outcomes).toEqual({ docs: "ok", lessons: "ok", git: "ok" });
    const fresh = logged().slice(1);
    expect(fresh.length).toBeGreaterThanOrEqual(3);
    expect(fresh.every((l) => l.threadId !== blockedThread)).toBe(true);
  });

  it("mixed: the block is on the lessons db, docs already returned hits; abort → the cancelled line with no docs hits, outcomes {docs: ok, lessons: cancelled, git: cancelled}", async () => {
    const { fake, rec, outcomes } = await setup("lessons");
    const ac = new AbortController();
    const call = search(fake, { query: "token", scope: SCOPES, kind: "pr" }, ac.signal);
    await until(() => rec.rec.run.length === 3);
    await outcomes.docs; // docs finished in the worker
    await sleep(300); // …and the kernel processed its hits
    ac.abort();
    const r = await call;
    expect(textOf(r)).toBe(CANCELLED);
    expect(textOf(r)).not.toContain("alpha.md");
    expect(detailsOf(r)).toMatchObject({ hits: 0, aborted: true, outcomes: { docs: "ok", lessons: "cancelled", git: "cancelled" } });
    for (const run of rec.rec.run) expect(run.opts.signal).toBe(ac.signal);
  });
});
