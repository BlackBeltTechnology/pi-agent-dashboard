// Rollback (test-plan #X3, K6.2, K11) on the real-AgentSession contract harness. A session used with the kernel
// `active` (docs and lessons searches, a markdown write under the lessons root), still running: the flag is set
// off, `/context purge` runs in that session, the session ends, and the next one starts.
//   - `/context purge` is no command any more: it prints the usage line, which names `status` only, and changes
//     no file (names, sizes and bytes under `context_manager/` and kb's store are as before); ending the session
//     does not delete anything either (the kernel has no delete path);
//   - the next session is inert (the flag is off at load): no kernel tool, no kernel message; kb-extension
//     contributes its `dox_doctrine` section itself and runs its guard and its reindex;
//   - the kb store's `index.db` is changed only through kb-extension's reindex: its row counts did not move across
//     the kernel's lessons work, the purge command or the shutdown, the kernel only sent read ops (`search`/`fetch`) for it
//     and never closed it, and they moved when kb-extension reindexed a changed docs file.
// Harness: helpers/agent-session.ts (task 2.2); exemplar resume.contract.test.ts.
// See change: context-manager-kernel (task 12.1).
import { existsSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { SqliteFtsStore, setQueryWorkerHost } from "@blackbelt-technology/pi-dashboard-kb";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DOX_DELIMITER } from "../../../kb-extension/src/doctrine.js";
import kbExtension from "../../../kb-extension/src/extension.js";
import { createKernel } from "../extension.js";
import { REGISTRY_KEY } from "../registry.js";
import { fauxAssistantMessage, fauxToolCall, type Harness, startHarness } from "./helpers/agent-session.js";
import { GUARD_TEXT } from "./helpers/kb-rig.js";
import { body, installRecordingHost, sleep } from "./helpers/lessons-rig.js";

vi.setConfig({ testTimeout: 120_000 });

let home: string;
let root: string;
let prevHome: string | undefined;
let prevEnv: string | undefined;
const open: Harness[] = [];

const cwd = (): string => join(root, "work");
const configFile = (): string => join(cwd(), ".pi", "dashboard", "context_manager.json");
const setFlag = (enabled: boolean): void => writeFileSync(configFile(), JSON.stringify({ enabled }));

beforeEach(() => {
  home = realpathSync(mkdtempSync(join(tmpdir(), "cm-rollback-home-")));
  root = realpathSync(mkdtempSync(join(tmpdir(), "cm-rollback-root-")));
  prevHome = process.env.HOME;
  prevEnv = process.env.PI_CONTEXT_MANAGER;
  process.env.HOME = home;
  delete process.env.PI_CONTEXT_MANAGER;
  delete process.env.KB_DOCTRINE_PATH;
  vi.spyOn(console, "warn").mockImplementation(() => {});
  vi.spyOn(console, "info").mockImplementation(() => {});
});
afterEach(() => {
  for (const h of open.splice(0)) h.cleanup();
  setQueryWorkerHost(null)?.shutdown();
  delete (globalThis as Record<symbol, unknown>)[REGISTRY_KEY];
  vi.restoreAllMocks();
  if (prevHome === undefined) delete process.env.HOME;
  else process.env.HOME = prevHome;
  if (prevEnv === undefined) delete process.env.PI_CONTEXT_MANAGER;
  else process.env.PI_CONTEXT_MANAGER = prevEnv;
  for (const d of [home, root]) rmSync(d, { recursive: true, force: true });
});

const count = (haystack: string, needle: string): number => haystack.split(needle).length - 1;
const turn = (...calls: unknown[]) => fauxAssistantMessage(calls, { stopReason: "toolUse" });
const call = (id: string, name: string, args: Record<string, unknown>) => fauxToolCall(name, args, { id });

/** Every file under `dir` (recursive): name → size and content, so "changes no file" is a plain equality. */
function snapshot(dir: string): Record<string, string> {
  const out: Record<string, string> = {};
  const walk = (d: string): void => {
    for (const e of existsSync(d) ? readdirSync(d) : []) {
      const p = join(d, e);
      if (statSync(p).isDirectory()) walk(p);
      else out[p.slice(dir.length)] = `${statSync(p).size}:${readFileSync(p).toString("base64")}`;
    }
  };
  walk(dir);
  return out;
}

/** The kb store's row counts, read by a SELECT-only handle (no migration, no write). */
function kbCounts(db: string): { files: number; chunks: number; nodes: number; edges: number } {
  const store = SqliteFtsStore.openExisting(db);
  if (!store) throw new Error(`no kb index at ${db}`);
  try {
    return store.counts();
  } finally {
    store.close();
  }
}

describe("X3: rollback of a running kernel session", () => {
  it("flag off + `/context purge` in the live session prints the usage and changes no file; the next session is inert and kb-extension runs alone", async () => {
    const host = installRecordingHost();
    const kbDb = join(cwd(), ".pi", "dashboard", "kb", "index.db");
    const lessonsDir = join(cwd(), ".pi", "dashboard", "context_manager");
    const lessonsDb = join(lessonsDir, "lessons.db");

    // --- session 1: the kernel `active` (flag on in the project's config), used ---
    const printed: string[] = [];
    const first = await startHarness({
      root,
      notify: (message) => printed.push(message),
      extensionFactories: [createKernel({ loadCwd: cwd() }), kbExtension],
      projectFiles: {
        ".pi/dashboard/context_manager.json": JSON.stringify({ enabled: true }),
        ".pi/dashboard/knowledge_base.json": JSON.stringify({ sources: [{ kind: "filesystem", ref: "docs", priority: 5 }], dbPath: ".pi/dashboard/kb/index.db" }),
        "docs/a.md": `# Alpha guide\n${body("how the alpha rollback guide reads, with alphaquark in it")}\n`,
        ".pi/lessons/l.md": `# A lesson\n${body("rollbackquark: delete the derived index only behind the barrier")}\n`,
      },
      script: [
        turn(
          call("d1", "context_search", { query: "alphaquark", scope: "docs" }),
          call("l1", "context_search", { query: "rollbackquark", scope: "lessons" }),
          call("w1", "write", { path: ".pi/lessons/new.md", content: `# New lesson\n${body("freshquark written while the kernel is active")}\n` }),
        ),
        fauxAssistantMessage("done"),
      ],
    });
    open.push(first);
    await first.run("use the context tools");
    const results = first.toolResults();
    expect(results.find((r) => r.tool === "context_search" && r.text.includes("a.md"))).toBeDefined(); // docs
    expect(results.find((r) => r.tool === "context_search" && r.text.includes("l.md"))).toBeDefined(); // lessons
    expect(first.requests[0]?.system).toContain(DOX_DELIMITER);
    expect(first.activeTools()).toEqual(expect.arrayContaining(["context_search", "context_get"]));
    await sleep(900); // the debounced reindex of the markdown write settles
    expect(existsSync(lessonsDb)).toBe(true);

    const kbBefore = kbCounts(kbDb);
    expect(kbBefore.chunks).toBeGreaterThan(0);
    host.rec.closeDb.length = 0;
    const lessonsBefore = snapshot(lessonsDir);
    const kbDirBefore = snapshot(dirname(kbDb));
    expect(Object.keys(lessonsBefore).length).toBeGreaterThan(0);

    // --- the rollback: flag off, then `/context purge` in the still-running session ---
    setFlag(false);
    expect(first.activeTools()).toContain("context_search"); // the live session keeps its state: only the next one is off
    printed.length = 0;
    await first.run("/context purge");

    expect(printed).toHaveLength(1);
    expect(printed[0]).toMatch(/usage:.*status/); // the usage line…
    expect(printed[0]).not.toMatch(/purge/); // …names `status` only
    expect(snapshot(lessonsDir)).toEqual(lessonsBefore); // no file changed, none was deleted
    expect(snapshot(dirname(kbDb))).toEqual(kbDirBefore);
    expect(host.rec.closeDb).toEqual([]); // and the kernel closed nothing for it

    // --- end the session ---
    first.dispose();
    await sleep(300);
    expect(existsSync(lessonsDb)).toBe(true); // ending the session deletes nothing: the kernel has no delete path
    expect(kbCounts(kbDb)).toEqual(kbBefore); // nothing of the kernel's lessons work, the purge command or the shutdown touched kb's index
    for (const r of host.rec.run.filter((r) => r.msg.dbPath === kbDb)) expect(["search", "fetch"]).toContain(r.msg.op); // read ops only
    expect(host.rec.closeDb.every((c) => c.db === lessonsDb)).toBe(true); // the kernel never closed kb's database

    // --- the next session: the flag is off at load; a new process has no registry ---
    delete (globalThis as Record<symbol, unknown>)[REGISTRY_KEY];
    writeFileSync(join(cwd(), "docs", "b.md"), `# Beta guide\n${body("how the beta guide reads, with betaquark in it")}\n`);
    const second = await startHarness({
      root,
      extensionFactories: [createKernel({ loadCwd: cwd() }), kbExtension],
      script: [
        turn(call("k1", "kb_search", { query: "betaquark" })),
        turn(call("g1", "bash", { command: "rg needle ." }), call("g2", "bash", { command: "rg needle ." }), call("g3", "bash", { command: "rg needle ." })),
        fauxAssistantMessage("done"),
      ],
    });
    open.push(second);
    await second.run("look for the beta guide");

    // inert kernel: no tool, no command, no context section; kb-extension's own doctrine, once
    expect(second.activeTools()).not.toContain("context_search");
    expect(second.session.getAllTools().map((t) => t.name)).not.toContain("context_get");
    expect(second.activeTools()).toContain("kb_search");
    const system = second.requests[0]?.system ?? "";
    expect(count(system, DOX_DELIMITER)).toBe(1);
    expect(second.requests[0]?.activeTools).not.toContain("context_search");
    expect(JSON.stringify(second.requests[0]?.messages)).not.toContain("context-manager"); // no kernel message (customType) in the transcript
    expect(existsSync(lessonsDb)).toBe(true); // the inert kernel left the derived store as it was

    // kb-extension's reindex ran itself: the new docs file is found, and the store moved only now
    const kb = second.toolResults().find((r) => r.tool === "kb_search");
    expect(kb?.text).toContain("b.md");
    expect(kbCounts(kbDb).chunks).toBeGreaterThan(kbBefore.chunks);

    // kb-extension's guard ran itself: the third search without consulting the kb is told so
    const bash = second.toolResults().filter((r) => r.tool === "bash");
    expect(bash).toHaveLength(3);
    expect(bash[2]?.text).toContain(GUARD_TEXT);
    expect(bash.slice(0, 2).map((r) => r.text).join("\n")).not.toContain(GUARD_TEXT);
  });
});
