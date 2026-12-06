/**
 * FIXTURE twin of `flows-plugin`'s `flows-run-finalizes-on-forwarded-completion.test.ts`:
 * the same event-dispatched run finalization assertions, but the action is a
 * generic fixture contribution (`fixture.run`, emits `fixture:run`, completes on
 * `fixture_complete`), so the automation suite needs no first-party plugin.
 * See change: externalize-flows-and-subagents (D7, task 5.3).
 *
 * Event-dispatched run finalization, driven through the REAL plugin.
 *
 * Boots the production `registerPlugin` (real engine, real scanner, real
 * run-store) with a fixture action contribution published on the
 * publish/collect bus, fires the automation through the real `plugin_action`
 * run path, then pushes forwarded events into the handler the plugin itself
 * registered via `ctx.onEvent`. Assertions are on the on-disk run record the
 * production code wrote.
 *
 * This replaces `finalize-event-dispatched.test.ts`, which re-implemented the
 * finalize branch inside the test file and therefore passed while production
 * was 100% broken. Nothing here is re-implemented.
 * See change: fix-automation-run-lifecycle.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { registerPlugin } from "../server/index.js";
import { drainRunStore, listRuns, readChildRuns } from "../server/run-store.js";

const ENGINE_INIT_WAIT_MS = 1400;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * Poll a bounded observable instead of sleeping a fixed interval. `fire()`'s
 * fixed `sleep(300)` returned before the engine had started the run under fork
 * contention, yielding an empty runId (observed failure:
 * `expect(runId).toBeTruthy()`). See change: contention-harden-real-process-tests.
 */
async function waitFor<T>(read: () => T | undefined, timeoutMs = 20_000): Promise<T | undefined> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const value = read();
    if (value !== undefined) return value;
    if (Date.now() >= deadline) return undefined;
    await sleep(25);
  }
}

type RawEvent = { eventType?: string; data?: Record<string, unknown> };

interface Harness {
  repo: string;
  /** The handler the plugin registered via ctx.onEvent. */
  onEvent: (sessionId: string, event: RawEvent) => void;
  emitted: Array<{ sessionId: string; eventType: string; data: unknown }>;
  sentPrompts: Array<{ sessionId: string; text: string }>;
  stampSession: (sessionId: string, runId: string) => Promise<void>;
  fire: (name: string) => Promise<string>;
  runs: () => ReturnType<typeof listRuns>;
  run: (runId: string) => Promise<Awaited<ReturnType<typeof listRuns>>[number] | undefined>;
  resultOf: (runId: string) => Promise<string>;
}

/** Generic event-dispatched action: emits `fixture:run`, completes on `fixture_complete`. */
function fixtureActionContributions(namesForCwd: (cwd: string) => string[]) {
  return [
    {
      id: "fixture.run",
      source: "fixture",
      label: "Run a fixture",
      available: (cwd: string) => namesForCwd(cwd).length > 0,
      payloadSchema: [{ key: "flow", label: "Name", type: "string" as const }],
      emits: ["fixture:run"],
      buildEvent: ({ payload }: { payload: Record<string, unknown> }) => ({
        eventType: "fixture:run",
        data: { flowName: String(payload.flow ?? ""), task: String(payload.task ?? "") },
        completion: {
          eventType: "fixture_complete",
          summarize: (d: Record<string, unknown> | undefined) => {
            const summary = (d as { lastResult?: { result?: { summary?: string } } } | undefined)?.lastResult?.result?.summary;
            return `fixture done${summary ? `: ${summary}` : ""}`;
          },
        },
      }),
    },
  ];
}

async function boot(
  automation: { name: string; yaml: string },
  flowsForCwd: (cwd: string) => string[] = () => ["ns:demo"],
): Promise<Harness> {
  const repo = fs.mkdtempSync(path.join(os.tmpdir(), "auto-finalize-"));
  const dir = path.join(repo, ".pi", "automation", automation.name);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, "automation.yaml"), automation.yaml);

  const provided = new Map<string, unknown>();
  const sessions = new Map<string, { automationRun?: { runId?: string } }>();
  const emitted: Harness["emitted"] = [];
  const sentPrompts: Harness["sentPrompts"] = [];
  let onEvent: Harness["onEvent"] = () => {};
  let browserHandler: ((msg: unknown) => void) | undefined;
  let lastRunId = "";

  const ctx = {
    fastify: { get: () => {}, post: () => {}, delete: () => {}, addHook: () => {} },
    sessionManager: {
      listAll: () => [{ cwd: repo }],
      getSession: (id: string) => sessions.get(id),
    },
    eventStore: {},
    broadcastToSubscribers: () => {},
    registerPiHandler: () => {},
    registerBrowserHandler: (_type: string, h: (msg: unknown) => void) => {
      browserHandler = h;
    },
    onEvent: (h: Harness["onEvent"]) => {
      onEvent = h;
    },
    onSessionEnded: () => {},
    sendToSession: (sessionId: string, text: string) => {
      sentPrompts.push({ sessionId, text });
    },
    emitEventToSession: (sessionId: string, eventType: string, data: unknown) => {
      emitted.push({ sessionId, eventType, data });
    },
    spawnSession: async () => ({ success: true, spawnToken: "tok" }),
    abortSession: async () => true,
    abortSpawnedRun: async () => true,
    provide: (k: string, v: unknown) => provided.set(k, v),
    // Host lookup the registry's subset check uses: the fixture manifest's emits.
    // See change: harden-git-terminal-plugin-boundaries (D16).
    // `host.knownFolderCwds`: the WS `run` admits its cwd like the REST route
    // (see change: harden-path-and-process-guards, #1104).
    consume: (k: string) =>
      k === "host.pluginManifestEmits"
        ? (id: string) => (id === "fixture" ? ["fixture:run"] : [])
        : k === "host.knownFolderCwds"
          ? () => [repo]
          : provided.get(k),
    // The host records the provider per key: the test publishes on the fixture's behalf.
    consumeAll: (prefix: string) =>
      [...provided.entries()]
        .filter(([k]) => k.startsWith(prefix))
        .map(([key, value]) => ({ key, value, provider: key.slice("automation.action.".length) })),
    getPluginConfig: () => ({ scanGlobalScope: false, scanFolderScope: true }),
    updatePluginConfig: async () => {},
    logger: {
      info: (m: string) => {
        const hit = /runId=(\S+)/.exec(m);
        if (hit && m.includes("automation run")) lastRunId = hit[1] ?? "";
      },
      warn: () => {},
      error: () => {},
    },
  } as unknown as Parameters<typeof registerPlugin>[0];

  // A fixture plugin publishes a generic event-dispatched action contribution.
  ctx.provide("automation.action.fixture", fixtureActionContributions(flowsForCwd));
  await registerPlugin(ctx);
  await sleep(ENGINE_INIT_WAIT_MS); // plugin defers engine init

  return {
    repo,
    get onEvent() {
      return onEvent;
    },
    emitted,
    sentPrompts,
    // Children own the session stamp: resolve the (single) child of the parent
    // occurrence and stamp the session with the CHILD run id.
    // See change: add-automation-concurrent-spawn.
    stampSession: async (sessionId, runId) => {
      await drainRunStore();
      const parent = (await listRuns(repo)).find((r) => r.runId === runId);
      const childId = parent?.children?.length ? (await readChildRuns(repo, parent))[0]!.runId : runId;
      sessions.set(sessionId, { automationRun: { runId: childId } });
    },
    fire: async (name) => {
      lastRunId = "";
      browserHandler?.({ pluginId: "automation", action: "run", payload: { scope: "folder", cwd: repo, name } });
      // Poll the logged run id instead of sleeping a fixed 300 ms.
      await waitFor(() => (lastRunId ? lastRunId : undefined));
      return lastRunId;
    },
    // Reads flush the engine's write-behind persistence first.
    runs: async () => { await drainRunStore(); return listRuns(repo); },
    run: async (runId) => { await drainRunStore(); return (await listRuns(repo)).find((r) => r.runId === runId); },
    resultOf: async (runId) => {
      await drainRunStore();
      const parent = (await listRuns(repo)).find((r) => r.runId === runId);
      const dir = parent?.children?.length ? (await readChildRuns(repo, parent))[0]!.dir : parent?.dir;
      const file = dir ? path.join(dir, "result.md") : "";
      return file && fs.existsSync(file) ? fs.readFileSync(file, "utf8") : "";
    },
  };
}

const MODEL = "anthropic/claude-haiku-4-5";
const NEVER_CRON = '"0 0 1 1 *"';

const fixtureRunYaml = `on: { kind: schedule, cron: ${NEVER_CRON} }
action: { kind: fixture.run, payload: { flow: "ns:demo", task: "t" } }
model: "${MODEL}"
mode: local
`;

const promptYaml = `on: { kind: schedule, cron: ${NEVER_CRON} }
action: { kind: prompt, prompt: ./prompt.md }
model: "${MODEL}"
mode: local
`;

const FIXTURE_COMPLETE: RawEvent = {
  eventType: "fixture_complete",
  data: {
    flowName: "ns:demo",
    status: "success",
    lastResult: { result: { summary: "3 invoices processed" } },
  },
};

let cleanup: string[] = [];
beforeEach(() => {
  cleanup = [];
});
afterEach(async () => {
  await drainRunStore();
  for (const dir of cleanup) fs.rmSync(dir, { recursive: true, force: true });
});

describe("fixture.run run finalization (real handler)", () => {
  it("finalizes done on the forwarded completion event, with the action's summary", async () => {
    const h = await boot({ name: "a1", yaml: fixtureRunYaml });
    cleanup.push(h.repo);

    const runId = await h.fire("a1");
    expect(runId).toBeTruthy();
    expect((await h.run(runId))?.status).toBe("running");

    const sid = "sess-1";
    await h.stampSession(sid, runId);
    h.onEvent(sid, { eventType: "model_change", data: {} });

    // the action dispatched by EVENT, not by prompt
    expect(h.emitted).toEqual([
      { sessionId: sid, eventType: "fixture:run", data: { flowName: "ns:demo", task: "t" } },
    ]);
    expect(h.sentPrompts).toHaveLength(0);

    h.onEvent(sid, FIXTURE_COMPLETE);
    await sleep(50);

    expect((await h.run(runId))?.status).toBe("done");
    expect(await h.resultOf(runId)).toContain("3 invoices processed");
  });

  it("does NOT finalize on an unrelated forwarded event", async () => {
    const h = await boot({ name: "a1", yaml: fixtureRunYaml });
    cleanup.push(h.repo);
    const runId = await h.fire("a1");
    const sid = "sess-1";
    await h.stampSession(sid, runId);
    h.onEvent(sid, { eventType: "model_change", data: {} });

    h.onEvent(sid, { eventType: "fixture_unrelated", data: {} });
    await sleep(50);

    expect((await h.run(runId))?.status).toBe("running");
  });

  it("prefers buffered assistant text over the action summarizer", async () => {
    const h = await boot({ name: "a1", yaml: fixtureRunYaml });
    cleanup.push(h.repo);
    const runId = await h.fire("a1");
    const sid = "sess-1";
    await h.stampSession(sid, runId);
    h.onEvent(sid, { eventType: "model_change", data: {} });

    h.onEvent(sid, {
      eventType: "turn_end",
      data: { message: { role: "assistant", content: [{ type: "text", text: "hand-written result" }] } },
    });
    h.onEvent(sid, FIXTURE_COMPLETE);
    await sleep(50);

    expect((await h.run(runId))?.status).toBe("done");
    expect(await h.resultOf(runId)).toContain("hand-written result");
  });

  it("a second terminal event after finalization is a no-op", async () => {
    const h = await boot({ name: "a1", yaml: fixtureRunYaml });
    cleanup.push(h.repo);
    const runId = await h.fire("a1");
    const sid = "sess-1";
    await h.stampSession(sid, runId);
    h.onEvent(sid, { eventType: "model_change", data: {} });
    h.onEvent(sid, FIXTURE_COMPLETE);
    await sleep(50);
    const before = JSON.stringify(await h.run(runId));

    h.onEvent(sid, { eventType: "agent_end", data: {} });
    await sleep(50);

    expect(JSON.stringify(await h.run(runId))).toBe(before);
    expect((await h.runs()).filter((r) => r.runId === runId)).toHaveLength(1);
  });

  it("a prompt-dispatch run (no declared completion) still finalizes on agent_end", async () => {
    const h = await boot({ name: "p1", yaml: promptYaml });
    cleanup.push(h.repo);
    fs.writeFileSync(path.join(h.repo, ".pi", "automation", "p1", "prompt.md"), "do the thing");

    const runId = await h.fire("p1");
    const sid = "sess-1";
    await h.stampSession(sid, runId);
    h.onEvent(sid, { eventType: "model_change", data: {} });

    // prompt-dispatch seeds text, emits nothing
    expect(h.sentPrompts.map((p) => p.text)).toEqual(["do the thing"]);
    expect(h.emitted).toHaveLength(0);

    h.onEvent(sid, FIXTURE_COMPLETE); // not its completion signal
    await sleep(50);
    expect((await h.run(runId))?.status).toBe("running");

    h.onEvent(sid, { eventType: "agent_end", data: {} });
    await sleep(50);
    expect((await h.run(runId))?.status).toBe("done");
  });
});
