// Shared rig for the fused-abort suites (`fused-abort.test.ts`, blocking, and `fused-abort.budget.test.ts`,
// budget lane): the real shared worker with a blocking variant for the docs or lessons db, wrapped so the three
// scopes' requests enter the host in the order docs → lessons → git. See change: context-manager-kernel (task 9.9b);
// migrate-budget-assertions.
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createQueryWorkerHost, type QueryOutcome, type QueryWorkerHost, setQueryWorkerHost } from "@blackbelt-technology/pi-dashboard-kb";
import { afterEach, expect } from "vitest";
import { REGISTRY_KEY } from "../../registry.js";
import { bootGit, gitProject } from "./git-rig.js";
import { installRecordingHost, type RecordingHost, sleep, useLessonsRig, writeLesson } from "./lessons-rig.js";
import { detailsOf, search } from "./tool-rig.js";

const LOGGING_WORKER = new URL("./logging-query-worker.mjs", import.meta.url);
export const CANCELLED = "(cancelled — no results retrieved)";
export const SCOPES = ["docs", "lessons", "git"];

interface Logged {
  op: string;
  dbPath: string;
  threadId: number;
}

export function useFusedAbortRig() {
  const rig = useLessonsRig();
  let dir: string;
  afterEach(() => {
    writeFileSync(join(dir, "release"), ""); // let an abandoned worker finish
    delete (globalThis as Record<symbol, unknown>)[REGISTRY_KEY];
    rmSync(dir, { recursive: true, force: true });
  });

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

  return { rig, logged, setup, until };
}
