// Kernel retrieval is worker-only (test-plan #E42, K6.2): with the shared query worker disabled
// (`KB_QUERY_WORKER=0`) or failing to load, every scope of `context_search` is `failed` with its tagged
// `kb: retrieval unavailable (query worker <reason>)` line and no hits; `context_get` (lessons, docs neighbours)
// returns the same line untagged; nothing the kernel does searches on the session thread; `kb_search` then
// answers through its in-process fallback with one warning.
// Exemplars: packages/kb/src/__tests__/query-worker-host.test.ts (`workerUrl` load-failure variant),
// packages/kb-extension/src/__tests__/query-worker-tools.test.ts. See change: context-manager-kernel (task 9.9f).
import { createQueryWorkerHost, SqliteFtsStore, setQueryWorkerHost } from "@blackbelt-technology/pi-dashboard-kb";
import { afterEach, describe, expect, it, vi } from "vitest";
import { REGISTRY_KEY } from "../registry.js";
import { bootGit, gitProject } from "./helpers/git-rig.js";
import { useLessonsRig, writeLesson } from "./helpers/lessons-rig.js";
import { detailsOf, get, kbCall, search, textOf } from "./helpers/tool-rig.js";

vi.setConfig({ testTimeout: 60_000 });

const FAKE_WORKER = new URL("../../../kb/src/__tests__/helpers/fake-query-worker.mjs", import.meta.url);

const rig = useLessonsRig();
afterEach(() => {
  delete (globalThis as Record<symbol, unknown>)[REGISTRY_KEY];
});

const SCOPES = ["docs", "lessons", "git"];
const states = [
  {
    name: "KB_QUERY_WORKER=0",
    reason: "disabled",
    apply: () => {
      process.env.KB_QUERY_WORKER = "0";
      setQueryWorkerHost(null)?.shutdown(); // the next `queryWorkerHost()` reads the kill switch
    },
  },
  {
    name: "a workerUrl that fails to load",
    reason: "load-failed: boom",
    apply: () => {
      setQueryWorkerHost(null)?.shutdown();
      setQueryWorkerHost(createQueryWorkerHost({ workerUrl: FAKE_WORKER, useWorker: true, workerData: { loadFailed: "boom" } }));
    },
  },
];

describe.each(states)("E42: $name", ({ reason, apply }) => {
  it("every scope fails with its tagged line and no hits; context_get returns the line untagged; nothing searches on the session thread; kb_search falls back with one warning", async () => {
    gitProject(rig);
    writeLesson(rig, "a.md", "token lesson body for the worker-only check");
    const fake = await bootGit(rig);
    // indexed docs, lessons and git, through the real worker
    const warm = await search(fake, { query: "token", scope: SCOPES, kind: "pr" });
    expect(detailsOf(warm).outcomes).toEqual({ docs: "ok", lessons: "ok", git: "ok" });
    const refs = await search(fake, { query: "token", scope: "lessons", format: "json" });
    const lessonPath = (JSON.parse(textOf(refs).split("\n").pop() as string) as { path: string }[])[0].path;
    const before = rig.warn.mock.calls.length;

    apply();
    const spy = vi.spyOn(SqliteFtsStore.prototype, "search");
    const line = `kb: retrieval unavailable (query worker ${reason})`;

    const r = await search(fake, { query: "token", scope: SCOPES });
    expect(textOf(r).split("\n")).toEqual(SCOPES.map((s) => `[${s}] ${line}`));
    expect(detailsOf(r)).toMatchObject({ hits: 0, outcomes: { docs: "failed", lessons: "failed", git: "failed" } });
    const json = await search(fake, { query: "token", scope: SCOPES, format: "json" });
    expect(textOf(json).split("\n")).toEqual([...SCOPES.map((s) => `[${s}] ${line}`), "[]"]);

    expect(textOf(await get(fake, { scope: "lessons", ref: lessonPath }))).toBe(line);
    expect(textOf(await get(fake, { ref: "docs/alpha.md", neighbors: 1 }))).toBe(line);
    expect(spy).not.toHaveBeenCalled();
    // the kernel's calls never warn themselves; a load failure is warned once by the host at its first request (W10)
    expect(rig.warn.mock.calls.length - before).toBe(reason === "disabled" ? 0 : 1);

    // `kb_search`: the in-process fallback, one warning
    const kb = await kbCall(fake, "kb_search", { query: "token" });
    expect(textOf(kb)).toContain("alpha.md");
    expect(spy).toHaveBeenCalled();
    expect(rig.warn.mock.calls.length - before).toBe(1); // one warning in all, naming the reason
    expect(String(rig.warn.mock.calls[before][0])).toContain(reason === "disabled" ? "disabled" : "load-failed: boom");
  });
});
