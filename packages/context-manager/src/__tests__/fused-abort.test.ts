// Stop on the real worker (test-plan #X5, K7): the real shared worker with a blocking variant for the docs db;
// the lessons and git requests queue behind it. Aborting the tool `signal` while `context_search
// {scope:[docs,lessons,git]}` waits returns the cancelled line before docs is released, `outcomes` cancelled for
// all three, the queued requests never reach the worker, every request carries the same signal, and the next call
// succeeds on a fresh worker. Mixed run: the block is on the lessons db, docs already returned hits.
// Exemplars: packages/kb/src/__tests__/query-worker-host.test.ts, query-worker-tools.test.ts.
// See change: context-manager-kernel (task 9.9b).
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createQueryWorkerHost, type QueryOutcome, type QueryWorkerHost, setQueryWorkerHost } from "@blackbelt-technology/pi-dashboard-kb";
import { afterEach, describe, expect, it, vi } from "vitest";
import { REGISTRY_KEY } from "../registry.js";
import { bootGit, gitProject } from "./helpers/git-rig.js";
import { installRecordingHost, type RecordingHost, sleep, useLessonsRig, writeLesson } from "./helpers/lessons-rig.js";
import { detailsOf, search, textOf } from "./helpers/tool-rig.js";

vi.setConfig({ testTimeout: 60_000 });

const LOGGING_WORKER = new URL("./helpers/logging-query-worker.mjs", import.meta.url);
const CANCELLED = "(cancelled — no results retrieved)";
const SCOPES = ["docs", "lessons", "git"];

const rig = useLessonsRig();
let dir: string;
afterEach(() => {
  writeFileSync(join(dir, "release"), ""); // let an abandoned worker finish
  delete (globalThis as Record<symbol, unknown>)[REGISTRY_KEY];
  rmSync(dir, { recursive: true, force: true });
});

interface Logged {
  op: string;
  dbPath: string;
  threadId: number;
}
const logged = (): Logged[] =>
  readFileSync(join(dir, "worker.log"), "utf8")
    .split("\n")
    .filter(Boolean)
    .map((l) => JSON.parse(l) as Logged);

/** The real worker blocking `search` on `blockDb`, wrapped so the three scopes' requests enter the host in the order docs → lessons → git. */
async function setup(blockDb: "docs" | "lessons") {
  dir = mkdtempSync(join(tmpdir(), "cm-fused-abort-"));
  writeFileSync(join(dir, "worker.log"), "");
  const release = join(dir, "release");
  writeFileSync(release, ""); // warm-up phase: nothing blocks
  gitProject(rig);
  writeLesson(rig, "a.md", "token lesson body for the abort check");
  const docsDb = join(rig.root, ".pi", "dashboard", "kb", "index.db");
  const blocked = blockDb === "docs" ? docsDb : rig.db;
  const real = createQueryWorkerHost({ workerUrl: LOGGING_WORKER, useWorker: true, workerData: { block: { op: "search", dbPath: blocked, releaseFile: release }, logFile: join(dir, "worker.log") } });
  const rec: RecordingHost = installRecordingHost(real);
  const role = (db: string): "docs" | "lessons" | "git" => (db === docsDb ? "docs" : db === rig.db ? "lessons" : "git");
  // `arm()` makes the next docs → lessons → git requests enter the host in that order (each waits for the previous one's `run` call)
  const posted: Record<string, () => void> = {};
  let gates: Record<string, Promise<void>> = {};
  const arm = (): void => {
    gates = { docs: Promise.resolve(), lessons: new Promise((r) => (posted.docs = r)), git: new Promise((r) => (posted.lessons = r)) };
  };
  let ordered = false;
  const outcomes: Record<string, Promise<unknown>> = {};
  const gated: QueryWorkerHost = {
    ...rec.host,
    run: async (msg, opts) => {
      const r = role(String(msg.dbPath));
      if (ordered) await gates[r];
      const out = rec.host.run(msg, opts) as Promise<QueryOutcome<never>>;
      outcomes[r] = out;
      posted[r]?.();
      return out;
    },
  };
  setQueryWorkerHost(gated);
  const fake = await bootGit(rig);
  // warm the three indexes (nothing blocks yet), then block and order
  const warm = await search(fake, { query: "token", scope: SCOPES, kind: "pr" });
  expect(detailsOf(warm).outcomes).toEqual({ docs: "ok", lessons: "ok", git: "ok" });
  rmSync(release);
  arm();
  ordered = true;
  rec.rec.run.length = 0;
  writeFileSync(join(dir, "worker.log"), "");
  return { fake, rec, role, release, outcomes };
}

const until = async (cond: () => boolean, ms = 15_000): Promise<void> => {
  for (const t0 = Date.now(); !cond() && Date.now() - t0 < ms; ) await sleep(20);
  expect(cond()).toBe(true);
};

describe("X5: Stop during real worker-backed fusion", () => {
  it.each(["condensed", "json"])("(%s) abort while docs is blocked: cancelled before the release, queued requests never reach the worker, the next call works on a fresh worker", async (format) => {
    const { fake, rec, release } = await setup("docs");
    const ac = new AbortController();
    const call = search(fake, { query: "token", scope: SCOPES, kind: "pr", format }, ac.signal);
    await until(() => rec.rec.run.length === 3);
    await sleep(100);
    expect(logged().map((l) => l.op)).toEqual(["search"]); // only the blocked docs request reached the worker
    const blockedThread = logged()[0].threadId;

    const t0 = performance.now();
    ac.abort();
    const r = await call; // resolves while the worker is still blocked: nothing was released
    expect(performance.now() - t0).toBeLessThan(2_000);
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
