/**
 * Engine integration tests (injected I/O):
 *  - prompt + skill spawn paths (§5.2)
 *  - status transitions + result.md capture (§5.4)
 *  - effective visibility passed on the spawn stamp (§5.x)
 * See change: add-automation-plugin.
 */

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createMapServerAliasProvider } from "../../../dashboard-plugin-runtime/src/test-support/alias-fixture.js";
import { ActionRegistry } from "../server/action-registry.js";
import { buildRunDispatch, buildRunPrompt, createEngine, effectiveVisibility, runSessionName } from "../server/engine.js";
import { collectFolderScopeBases } from "../server/folder-scope-contributions.js";
import {
  drainRunStore,
  listRuns,
  readChildRuns,
  finishRun as storeFinishRun,
  startChildRun as storeStartChildRun,
  startParentRun as storeStartParentRun,
  startRun as storeStartRun,
} from "../server/run-store.js";
import type { DiscoveredAutomation, RunRecord } from "../shared/automation-types.js";

/** `@` provider double over a fixed alias map (since P4 `@` refs expand through `model.aliases`). */
const mapAliases = (roles: Record<string, string>) => createMapServerAliasProvider(() => roles);

/** List the scope's records after every write-behind write has landed. */
async function listRunsFlushed(base: string, name?: string): Promise<RunRecord[]> {
  await drainRunStore();
  return listRuns(base, name);
}

/** The single parent occurrence for `name` (fan-out model: one fire = one parent). */
async function parentRun(repoBase: string, name: string, runId?: string): Promise<RunRecord> {
  await drainRunStore(); // write-behind: let the engine's persistence land first
  const runs = await listRunsFlushed(repoBase, name);
  return (runId ? runs.find((r) => r.runId === runId) : runs[0])!;
}
/** Child records of the parent occurrence for `name`. */
async function children(repoBase: string, name: string, runId?: string): Promise<RunRecord[]> {
  return await readChildRuns(repoBase, await parentRun(repoBase, name, runId));
}

/** Armed/runner key: scope + the automation's own directory (see change: fix-automation-key-collision). */
const keyOf = (scope: "folder" | "global", base: string, name: string): string =>
  `${scope}:${path.join(base, ".pi", "automation", name)}`;

let repo: string;
beforeEach(() => {
  repo = fs.mkdtempSync(path.join(os.tmpdir(), "auto-engine-"));
});
afterEach(async () => {
  await drainRunStore(); // no write-behind may recreate the dir after cleanup
  fs.rmSync(repo, { recursive: true, force: true });
});

function promptAutomation(name: string, promptBody: string): DiscoveredAutomation {
  const dir = path.join(repo, ".pi", "automation", name);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, "prompt.md"), promptBody);
  fs.writeFileSync(
    path.join(dir, "automation.yaml"),
    `on: { kind: schedule, cron: "* * * * *" }\naction: { kind: prompt, prompt: ./prompt.md }\nmodel: "@fast"\nmode: local\n`,
  );
  return {
    name,
    scope: "folder",
    dir,
    valid: true,
    config: {
      on: { kind: "schedule", cron: "* * * * *" },
      action: { kind: "prompt", prompt: "./prompt.md" },
      model: "@fast",
      mode: "local",
      sandbox: "workspace-write",
      concurrency: "skip",
    },
  };
}

function skillAutomation(name: string): DiscoveredAutomation {
  const dir = path.join(repo, ".pi", "automation", name);
  fs.mkdirSync(dir, { recursive: true });
  return {
    name,
    scope: "folder",
    dir,
    valid: true,
    config: {
      on: { kind: "schedule", cron: "* * * * *" },
      action: { kind: "skill", skill: "$recent-code-bugfix" },
      model: "anthropic/claude-sonnet-4-5",
      mode: "local",
      sandbox: "workspace-write",
      concurrency: "skip",
      visibility: "shown",
    },
  };
}

function makeEngine(spawnCalls: any[], roles: Record<string, string> = { fast: "anthropic/claude-haiku-4-5" }) {
  return createEngine({
    spawnSession: async (opts) => {
      spawnCalls.push(opts);
      return { success: true, spawnToken: `tok-${spawnCalls.length}` };
    },
    listScopes: () => [{ base: repo, scope: "folder" }],
    config: () => ({
      defaultVisibility: "hidden",
      retention: 100,
      defaultModel: "anthropic/claude-sonnet-4-5",
      scanFolder: true,
      scanGlobal: false,
      maxRunAgeMs: 30 * 60 * 1000,
    }),
    aliases: () => mapAliases(roles),
    warn: () => {},
  });
}

describe("runSessionName", () => {
  it("appends the zero-padded local start time to the automation name", () => {
    const at = new Date(2026, 0, 5, 7, 3).getTime();
    expect(runSessionName("nightly", at)).toBe("nightly 2026-01-05 07:03");
  });
});

describe("buildRunPrompt", () => {
  it("reads prompt.md for prompt actions", async () => {
    const a = promptAutomation("p", "Audit the changelog for omissions.");
    expect(buildRunPrompt(a)).toBe("Audit the changelog for omissions.");
  });
  it("emits the $skill token for skill actions", async () => {
    expect(buildRunPrompt(skillAutomation("s"))).toBe("$recent-code-bugfix");
  });
  it("delegates to a registered plugin action's buildPrompt with the payload", async () => {
    const reg = new ActionRegistry();
    reg.register({
      id: "flows.run",
      source: "flows",
      label: "Run",
      buildPrompt: ({ payload }) => `/flows run ${payload.flow as string} :: ${payload.task as string}`,
    });
    const a: DiscoveredAutomation = {
      name: "f",
      scope: "folder",
      dir: "/tmp/x/.pi/automation/f",
      valid: true,
      config: {
        on: { kind: "schedule", cron: "* * * * *" },
        action: { kind: "flows.run", payload: { flow: "nightly", task: "build" } },
        model: "@fast",
        mode: "local",
        sandbox: "workspace-write",
        concurrency: "skip",
      },
    };
    expect(buildRunPrompt(a, reg)).toBe("/flows run nightly :: build");
  });
});

describe("buildRunDispatch", () => {
  function flowAutomation(): DiscoveredAutomation {
    return {
      name: "f", scope: "folder", dir: "/tmp/x/.pi/automation/f", valid: true,
      config: {
        on: { kind: "schedule", cron: "* * * * *" },
        action: { kind: "flows.run", payload: { flow: "test:x", task: "go" } },
        model: "@fast", mode: "local", sandbox: "workspace-write", concurrency: "skip",
      },
    };
  }

  it("resolves an event dispatch for an event action", async () => {
    const reg = new ActionRegistry();
    reg.register({
      id: "flows.run", source: "flows", label: "Run", emits: ["flow:run"],
      buildEvent: ({ payload }) => ({ eventType: "flow:run", data: { flowName: payload.flow, task: payload.task } }),
    });
    expect(buildRunDispatch(flowAutomation(), reg)).toEqual({
      kind: "event", eventType: "flow:run", data: { flowName: "test:x", task: "go" },
    });
  });

  it("refuses undeclared and reserved event types (E24)", async () => {
    const mk = (emits: string[], eventType: string) => {
      const reg = new ActionRegistry();
      reg.register({ id: "flows.run", source: "flows", label: "Run", emits, buildEvent: () => ({ eventType }) });
      return buildRunDispatch(flowAutomation(), reg);
    };
    expect(mk(["flow:run"], "flow:run")).toMatchObject({ kind: "event", eventType: "flow:run" });
    expect(mk(["flow:run"], "flow:other")).toMatchObject({ kind: "refused" });
    expect(mk(["flow:run"], "roles:set")).toMatchObject({ kind: "refused" });
    // declared but reserved is still refused
    expect(mk(["roles:set"], "roles:set")).toMatchObject({ kind: "refused" });
  });

  it("resolves a prompt dispatch for a prompt action", async () => {
    const a = promptAutomation("p", "do the thing");
    expect(buildRunDispatch(a)).toEqual({ kind: "prompt", text: "do the thing" });
  });

  it("emits nothing (empty prompt) when buildEvent returns null", async () => {
    const reg = new ActionRegistry();
    reg.register({ id: "flows.run", source: "flows", label: "Run", emits: ["flow:run"], buildEvent: () => null });
    expect(buildRunDispatch(flowAutomation(), reg)).toEqual({ kind: "prompt", text: "" });
  });
});

describe("refused event dispatch fails the run (X12)", () => {
  it("spawns nothing and records an error run when buildEvent emits a reserved type", async () => {
    const calls: any[] = [];
    const reg = new ActionRegistry();
    reg.register({ id: "flows.run", source: "flows", label: "Run", emits: ["roles:set"], buildEvent: () => ({ eventType: "roles:set" }) });
    const engine = createEngine({
      spawnSession: async (opts: unknown) => { calls.push(opts); return { success: true, spawnToken: "t" }; },
      listScopes: () => [{ base: repo, scope: "folder" }],
      config: () => ({ defaultVisibility: "hidden", retention: 100, defaultModel: "anthropic/claude-sonnet-4-5", scanFolder: true, scanGlobal: false, maxRunAgeMs: 1800000 }),
      aliases: () => mapAliases(({ fast: "anthropic/claude-haiku-4-5" })),
      resolveRegistry: () => reg,
      warn: () => {},
    } as any);
    const a: DiscoveredAutomation = {
      name: "f", scope: "folder", dir: path.join(repo, ".pi/automation/f"), valid: true,
      config: {
        on: { kind: "schedule", cron: "* * * * *" },
        action: { kind: "flows.run", payload: {} },
        model: "@fast", mode: "local", sandbox: "workspace-write", concurrency: "skip",
      },
    };
    engine.startRunFor(a);
    expect(calls).toHaveLength(0);
    return Promise.resolve().then(async () => {
      await drainRunStore();
      const runs = await listRunsFlushed(repo, "f");
      expect(runs).toHaveLength(1);
      expect(runs[0]!.status).toBe("error");
    });
  });
});

// test-plan #SX8: a `buildEvent` that returns an eventType outside the action's
// declared `emits` (or a reserved one) is refused by the engine before
// dispatch — nothing is spawned/emitted, a warning is logged and the run ends
// in an error result (never left pending); a `null` return emits nothing and
// does not fail. See change: harden-git-terminal-plugin-boundaries (D16).
describe("buildEvent undeclared/reserved event refusal (SX8)", () => {
  function run(buildEvent: () => { eventType: string } | null) {
    const calls: any[] = [];
    const warnings: string[] = [];
    const reg = new ActionRegistry();
    reg.register({ id: "flows.run", source: "flows", label: "Run", emits: ["flow:run"], buildEvent });
    const engine = createEngine({
      spawnSession: async (opts: unknown) => { calls.push(opts); return { success: true, spawnToken: "t" }; },
      listScopes: () => [{ base: repo, scope: "folder" }],
      config: () => ({ defaultVisibility: "hidden", retention: 100, defaultModel: "anthropic/claude-sonnet-4-5", scanFolder: true, scanGlobal: false, maxRunAgeMs: 1800000 }),
      aliases: () => mapAliases(({ fast: "anthropic/claude-haiku-4-5" })),
      resolveRegistry: () => reg,
      warn: (m: string) => warnings.push(m),
    } as any);
    const a: DiscoveredAutomation = {
      name: "sx8", scope: "folder", dir: path.join(repo, ".pi/automation/sx8"), valid: true,
      config: {
        on: { kind: "schedule", cron: "* * * * *" },
        action: { kind: "flows.run", payload: {} },
        model: "@fast", mode: "local", sandbox: "workspace-write", concurrency: "skip",
      },
    };
    engine.startRunFor(a);
    return { calls, warnings, runs: async () => { await drainRunStore(); return listRuns(repo, "sx8"); } };
  }

  it.each(["roles:set", "custom:thing"])("refuses %s: nothing spawned, warning logged, run ends in error", async (eventType) => {
    const { calls, warnings, runs } = run(() => ({ eventType }));
    expect(calls).toHaveLength(0);
    await Promise.resolve();
    const recorded = await runs();
    expect(recorded).toHaveLength(1);
    expect(recorded[0]!.status).toBe("error");
    expect(warnings.join("\n")).toContain(eventType);
  });

  it("a null buildEvent emits nothing and does not fail the dispatch", async () => {
    const reg = new ActionRegistry();
    reg.register({ id: "flows.run", source: "flows", label: "Run", emits: ["flow:run"], buildEvent: () => null });
    const automation: DiscoveredAutomation = {
      name: "sx8-null", scope: "folder", dir: path.join(repo, ".pi/automation/sx8-null"), valid: true,
      config: {
        on: { kind: "schedule", cron: "* * * * *" },
        action: { kind: "flows.run", payload: {} },
        model: "@fast", mode: "local", sandbox: "workspace-write", concurrency: "skip",
      },
    };
    expect(buildRunDispatch(automation, reg)).toEqual({ kind: "prompt", text: "" });
  });
});

describe("effectiveVisibility", () => {
  it("uses the per-automation override when present", async () => {
    expect(effectiveVisibility(skillAutomation("s"), "hidden")).toBe("shown");
  });
  it("falls back to the settings default", async () => {
    expect(effectiveVisibility(promptAutomation("p", "x"), "hidden")).toBe("hidden");
  });
});

describe("engine run lifecycle", () => {
  // test-plan #E26 (archive-service-sessions-on-end): every run declares
  // itself disposable-on-end, hidden or shown. (The goal plugin's spawn keeps
  // `lifecycle: { recover: false }` exactly — asserted with toEqual in
  // goal-plugin plugin-action-handler.test.ts.)
  it("declares archiveOnEnd on every run spawn, hidden and shown", async () => {
    const calls: any[] = [];
    const engine = makeEngine(calls);
    engine.startRunFor(promptAutomation("hidden-run", "x"));
    engine.startRunFor(skillAutomation("shown-run"));
    expect(calls).toHaveLength(2);
    expect(calls[0].pluginRef.automationRun.visibility).toBe("hidden");
    expect(calls[1].pluginRef.automationRun.visibility).toBe("shown");
    for (const call of calls) {
      expect(call.lifecycle).toEqual({ recover: false, finalizeOnSocketClose: true, archiveOnEnd: true });
    }
  });

  // test-plan #X2: once the run session is archived (evicted from the live
  // set) a late terminal / death event for it is a no-op.
  it("a late agent_end / death for an already-finalized (archived) run session is a no-op", async () => {
    const calls: any[] = [];
    const warnings: string[] = [];
    const engine = createEngine({
      spawnSession: async (opts) => {
        calls.push(opts);
        return { success: true, spawnToken: `tok-${calls.length}` };
      },
      listScopes: () => [{ base: repo, scope: "folder" }],
      config: () => ({
        defaultVisibility: "hidden",
        retention: 100,
        defaultModel: "anthropic/claude-sonnet-4-5",
        scanFolder: true,
        scanGlobal: false,
        maxRunAgeMs: 30 * 60 * 1000,
      }),
      aliases: () => mapAliases(({ fast: "anthropic/claude-haiku-4-5" })),
      warn: (m: string) => { warnings.push(m); },
    });
    const { runId } = engine.startRunFor(promptAutomation("nightly", "Find regressions."))!;
    engine.onSessionRegistered("sess-1", repo);
    engine.onSessionEnded("sess-1", "Found 1 regression in auth.");
    const parent = await parentRun(repo, "nightly", runId);
    const childBefore = JSON.stringify(await readChildRuns(repo, parent));
    const resultBefore = fs.readFileSync(path.join((await readChildRuns(repo, parent))[0]!.dir, "result.md"), "utf-8");

    expect(() => {
      engine.onSessionEnded("sess-1", "late duplicate");
      engine.onSessionDeath("sess-1");
    }).not.toThrow();

    expect((await parentRun(repo, "nightly", runId)).status).toBe("done");
    expect(JSON.stringify(await readChildRuns(repo, parent))).toBe(childBefore);
    expect(fs.readFileSync(path.join((await readChildRuns(repo, parent))[0]!.dir, "result.md"), "utf-8")).toBe(resultBefore);
    expect(warnings).toEqual([]);
  });

  it("prompt path: spawns with resolved model + hidden stamp, writes running record", async () => {
    const calls: any[] = [];
    const engine = makeEngine(calls);
    const a = promptAutomation("nightly", "Find regressions.");
    const r = engine.startRunFor(a);
    expect(r).not.toBeNull();
    expect(calls).toHaveLength(1);
    expect(calls[0].model).toBe("anthropic/claude-haiku-4-5"); // @fast resolved
    // Identity now travels inside the opaque `pluginRef`; the session name is a
    // top-level `--name` opt. See change: detach-automation-goal-from-core.
    // Session name = automation name + local start time.
    expect(calls[0].name).toMatch(/^nightly \d{4}-\d{2}-\d{2} \d{2}:\d{2}$/);
    expect(calls[0].pluginRef.automationRun).toMatchObject({ name: "nightly", visibility: "hidden" });
    expect(calls[0].pluginRef.kind).toBe("automation");
    expect(calls[0].lifecycle).toMatchObject({ recover: false, finalizeOnSocketClose: true });

    const runs = await listRunsFlushed(repo, "nightly");
    expect(runs).toHaveLength(1);
    expect(runs[0]!.status).toBe("running");
  });

  // test-plan #E20 (add-pending-question-stack, D11): unattended runs wait
  // indefinitely for ask_user answers; the model resolution is untouched.
  it("E20: run spawn carries the infinite-wait ask_user override; resolved model unchanged", async () => {
    const calls: any[] = [];
    const engine = makeEngine(calls);
    engine.startRunFor(promptAutomation("nightly", "Find regressions."));
    expect(calls).toHaveLength(1);
    expect(calls[0].scope.extensionConfig["pi-dashboard"].askUserPromptTimeoutSeconds).toBe("0");
    expect(calls[0].model).toBe("anthropic/claude-haiku-4-5"); // @fast still resolved
    expect(calls[0].pluginRef.kind).toBe("automation"); // existing fields intact
  });

  // test-plan #E53 (add-acp-session-driver): an automation with `agent` spawns
  // that ACP agent, never passes a model, and completes on the forwarded reply.
  it("ACP agent: spawns with agent and no model; run completes with the final reply as result", async () => {
    const calls: any[] = [];
    const engine = makeEngine(calls);
    const base = promptAutomation("acp-run", "Summarise the repo.");
    const a: DiscoveredAutomation = { ...base, config: { ...base.config!, agent: "qmt", action: { kind: "core.prompt", prompt: "./prompt.md" } } };
    const { runId } = engine.startRunFor(a)!;
    expect(calls).toHaveLength(1);
    expect(calls[0].agent).toBe("qmt");
    expect(calls[0]).not.toHaveProperty("model");
    expect(calls[0].pluginRef.automationRun.name).toBe("acp-run");
    engine.onSessionRegistered("sess-acp", repo);
    engine.onSessionEnded("sess-acp", "The repo is a dashboard.");
    const parent = await parentRun(repo, "acp-run", runId);
    expect(parent.status).toBe("done");
    const md = fs.readFileSync(path.join((await readChildRuns(repo, parent))[0]!.dir, "result.md"), "utf-8");
    expect(md).toContain("The repo is a dashboard.");
  });

  it("without agent the model is still passed (unchanged)", async () => {
    const calls: any[] = [];
    makeEngine(calls).startRunFor(promptAutomation("pi-run", "x"));
    expect(calls[0].model).toBe("anthropic/claude-haiku-4-5");
    expect(calls[0]).not.toHaveProperty("agent");
  });

  it("forwards mode + sandbox to the spawn hook", async () => {
    const calls: any[] = [];
    const engine = makeEngine(calls);
    // promptAutomation uses mode: local, sandbox: workspace-write.
    engine.startRunFor(promptAutomation("nightly", "x"));
    expect(calls[0].mode).toBe("local");
    expect(calls[0].sandbox).toBe("workspace-write");
    // skill fixture uses worktree by default? no — both use local; assert the
    // value flows through verbatim from config.
    const calls2: any[] = [];
    const engine2 = makeEngine(calls2);
    const base = skillAutomation("wt");
    const wt: DiscoveredAutomation = { ...base, config: { ...base.config!, mode: "worktree", sandbox: "read-only" } };
    engine2.startRunFor(wt);
    expect(calls2[0].mode).toBe("worktree");
    expect(calls2[0].sandbox).toBe("read-only");
  });

  it("skill path: spawns with bare model + shown stamp", async () => {
    const calls: any[] = [];
    const engine = makeEngine(calls);
    engine.startRunFor(skillAutomation("bugs"));
    expect(calls[0].model).toBe("anthropic/claude-sonnet-4-5");
    expect(calls[0].pluginRef.automationRun.visibility).toBe("shown");
  });

  it("captures result.md + done status on session end", async () => {
    const calls: any[] = [];
    const engine = makeEngine(calls);
    const a = promptAutomation("nightly", "Find regressions.");
    const { runId } = engine.startRunFor(a)!;

    // Simulate the (single) child session registering + ending.
    engine.onSessionRegistered("sess-1", repo);
    engine.onSessionEnded("sess-1", "Found 1 regression in auth.");

    const parent = await parentRun(repo, "nightly", runId);
    expect(parent.status).toBe("done");
    const child = (await readChildRuns(repo, parent))[0]!;
    const md = fs.readFileSync(path.join(child.dir, "result.md"), "utf-8");
    expect(md).toContain("Found 1 regression");
  });

  it("empty findings auto-archive on session end (child archived)", async () => {
    const calls: any[] = [];
    const engine = makeEngine(calls);
    engine.startRunFor(promptAutomation("nightly", "x"));
    engine.onSessionRegistered("sess-1", repo);
    engine.onSessionEnded("sess-1", "   ");
    expect((await children(repo, "nightly"))[0]!.archived).toBe(true);
    expect((await parentRun(repo, "nightly")).status).toBe("done");
  });

  it("unresolved @role → spawn with default model + run recorded error on end", async () => {
    const calls: any[] = [];
    const engine = makeEngine(calls, {}); // no roles → @fast unresolved
    const a = promptAutomation("nightly", "x");
    engine.startRunFor(a);
    expect(calls[0].model).toBe("anthropic/claude-sonnet-4-5"); // fell back to default
    engine.onSessionRegistered("sess-1", repo);
    engine.onSessionEnded("sess-1", "result");
    expect((await parentRun(repo, "nightly")).status).toBe("error");
    expect((await children(repo, "nightly"))[0]!.error).toContain("@fast");
  });

  it("isolates concurrent runs in the same cwd (no context overwrite)", async () => {
    // Two parallel runs of the same automation share a cwd (mode: local).
    // Each must keep its own pending context so register/end bind correctly.
    const calls: any[] = [];
    const engine = makeEngine(calls);
    const a: DiscoveredAutomation = { ...promptAutomation("par", "p"), config: { ...promptAutomation("par", "p").config!, concurrency: "parallel" } };
    const r1 = engine.startRunFor(a)!;
    const r2 = engine.startRunFor(a)!;
    expect(r1.runId).not.toBe(r2.runId);

    // FIFO register binding: first register → r1's child, second → r2's child.
    engine.onSessionRegistered("sessA", repo);
    engine.onSessionRegistered("sessB", repo);
    // End out of order — results must land on the right child records.
    engine.onSessionEnded("sessB", "findings B");
    engine.onSessionEnded("sessA", "findings A");

    const cA = (await children(repo, "par", r1.runId))[0]!;
    const cB = (await children(repo, "par", r2.runId))[0]!;
    expect(fs.readFileSync(path.join(cA.dir, "result.md"), "utf-8")).toContain("findings A");
    expect(fs.readFileSync(path.join(cB.dir, "result.md"), "utf-8")).toContain("findings B");
  });

  it("releases the runner slot when a spawn promise rejects (no deadlock)", async () => {
    const engine = createEngine({
      spawnSession: async () => {
        throw new Error("spawn boom");
      },
      listScopes: () => [{ base: repo, scope: "folder" }],
      config: () => ({ defaultVisibility: "hidden", retention: 100, scanFolder: true, scanGlobal: false, maxRunAgeMs: 30 * 60 * 1000 }),
      aliases: () => mapAliases(({ fast: "m" })),
      warn: () => {},
    });
    const a = promptAutomation("nightly", "x"); // concurrency: skip
    // First fire via the runner: spawn rejects → run finishes error + slot frees.
    engine.runner.fire(a);
    await Promise.resolve();
    await Promise.resolve();
    const after1 = await listRunsFlushed(repo, "nightly");
    expect(after1).toHaveLength(1);
    expect(after1[0]!.status).toBe("error");
    // Slot freed → a subsequent fire is NOT dropped by the skip policy.
    engine.runner.fire(a);
    await Promise.resolve();
    await Promise.resolve();
    expect(await listRunsFlushed(repo, "nightly")).toHaveLength(2);
  });

  it("pendingForRunId binds the exact run, immune to same-cwd FIFO races", async () => {
    // Two parallel runs share a cwd (mode: local). A runId-keyed lookup must
    // return the matching context regardless of enqueue/registration order —
    // this is what lets prompt delivery target the host-stamped session
    // instead of whatever session emits an event first at that cwd.
    const calls: any[] = [];
    const engine = makeEngine(calls);
    const base = promptAutomation("par", "p");
    const a: DiscoveredAutomation = { ...base, config: { ...base.config!, concurrency: "parallel" } };
    const r1 = engine.startRunFor(a)!;
    const r2 = engine.startRunFor(a)!;
    // Correlation is by CHILD run id (children own the session stamp).
    const c1 = (await children(repo, "par", r1.runId))[0]!.runId;
    const c2 = (await children(repo, "par", r2.runId))[0]!.runId;

    // Lookup by child runId returns the right pending context.
    expect(engine.pendingForRunId(c1)!.runId).toBe(c1);
    expect(engine.pendingForRunId(c2)!.runId).toBe(c2);

    // Bind sessions to children by runId (order intentionally "wrong" for FIFO:
    // c2 first). Each prompt must still land on its own child.
    engine.onSessionRegisteredForRun("sessB", c2);
    engine.onSessionRegisteredForRun("sessA", c1);
    engine.onSessionEnded("sessA", "findings A");
    engine.onSessionEnded("sessB", "findings B");

    const recA = (await children(repo, "par", r1.runId))[0]!;
    const recB = (await children(repo, "par", r2.runId))[0]!;
    expect(fs.readFileSync(path.join(recA.dir, "result.md"), "utf-8")).toContain("findings A");
    expect(fs.readFileSync(path.join(recB.dir, "result.md"), "utf-8")).toContain("findings B");
  });

  it("pendingForRunId returns undefined once a run is delivered", async () => {
    const calls: any[] = [];
    const engine = makeEngine(calls);
    const { runId } = engine.startRunFor(promptAutomation("once", "x"))!;
    const child = (await children(repo, "once", runId))[0]!.runId;
    expect(engine.pendingForRunId(child)).toBeDefined();
    engine.onSessionRegisteredForRun("sess-1", child);
    expect(engine.pendingForRunId(child)).toBeUndefined();
  });

  // Engine with an injected termination hook (records its call args).
  function makeStoppableEngine(terminations: any[], token = "tok-1") {
    const calls: any[] = [];
    const engine = createEngine({
      spawnSession: async (opts) => {
        calls.push(opts);
        return { success: true, spawnToken: token };
      },
      abortSpawnedRun: async ({ onResult: _onResult, ...args }) => {
        terminations.push(args);
        return true;
      },
      listScopes: () => [{ base: repo, scope: "folder" }],
      config: () => ({ defaultVisibility: "hidden", retention: 100, defaultModel: "m", scanFolder: true, scanGlobal: false, maxRunAgeMs: 30 * 60 * 1000 }),
      aliases: () => mapAliases(({ fast: "m" })),
      warn: () => {},
    });
    return { engine, calls };
  }

  // Let the async spawn `.then` run so ctx.spawnToken is captured.
  const flushSpawn = async () => { await Promise.resolve(); await Promise.resolve(); };

  it("stopRun (parent) cascades to the child by sessionId and finalizes once; later end is a no-op", async () => {
    const terminations: any[] = [];
    const { engine } = makeStoppableEngine(terminations);
    const { runId } = engine.startRunFor(promptAutomation("nightly", "x"))!;
    await flushSpawn();
    engine.onSessionRegistered("sess-1", repo);

    expect(await engine.stopRun(runId)).toBe("unconfirmed");
    expect(terminations).toEqual([{ sessionId: "sess-1", spawnToken: "tok-1" }]);
    const parent = await parentRun(repo, "nightly", runId);
    expect(parent.status).toBe("stopped");
    const child = (await readChildRuns(repo, parent))[0]!;
    expect(child.status).toBe("stopped");
    expect(child.error).toContain("stopped");
    expect(child.archived).toBeUndefined();

    // A later agent_end for that session must NOT re-finalize or duplicate.
    engine.onSessionEnded("sess-1", "late findings");
    expect((await parentRun(repo, "nightly", runId)).status).toBe("stopped");
    expect(terminations).toHaveLength(1);
  });

  // test-plan #X17 — terminating the session makes the bridge send
  // `session_unregister` (→ onSessionDeath) while `onSessionEnded` is still
  // inside abortSpawnedRun: the run must still finalize exactly once.
  // See change: fix-session-reclaim-tmux.
  it("a re-entrant session-death during the completion kill finalizes the run once", async () => {
    let engineRef: ReturnType<typeof createEngine> | undefined;
    const terminations: any[] = [];
    const engine = createEngine({
      spawnSession: async () => ({ success: true, spawnToken: "tok-x17" }),
      abortSpawnedRun: async ({ onResult: _onResult, ...args }) => {
        terminations.push(args);
        engineRef?.onSessionDeath("sess-x17", "");
        return true;
      },
      listScopes: () => [{ base: repo, scope: "folder" }],
      config: () => ({ defaultVisibility: "hidden", retention: 100, defaultModel: "m", scanFolder: true, scanGlobal: false, maxRunAgeMs: 30 * 60 * 1000 }),
      aliases: () => mapAliases(({ fast: "m" })),
      warn: () => {},
    });
    engineRef = engine;
    const { runId } = engine.startRunFor(promptAutomation("nightly", "x"))!;
    await flushSpawn();
    engine.onSessionRegistered("sess-x17", repo);
    engine.onSessionEnded("sess-x17", "Found regressions.");

    expect(terminations).toHaveLength(1);
    expect(await listRunsFlushed(repo, "nightly")).toHaveLength(1);
    expect((await parentRun(repo, "nightly", runId)).status).toBe("done");
  });

  it("stop during the spawn→register window terminates by spawnToken and leaves no zombie", async () => {
    const terminations: any[] = [];
    const { engine } = makeStoppableEngine(terminations, "tok-prereg");
    const { runId } = engine.startRunFor(promptAutomation("nightly", "x"))!;
    await flushSpawn(); // spawn resolved + token captured, but NO session_register yet

    // Stop before register: no sessionId bound, only the spawnToken handle.
    expect(await engine.stopRun(runId)).toBe("unconfirmed");
    expect(terminations).toEqual([{ spawnToken: "tok-prereg" }]);

    // The late register must find no pending child → no prompt delivery, no zombie.
    const childId = (await children(repo, "nightly", runId))[0]!.runId;
    engine.onSessionRegisteredForRun("late-sess", childId);
    expect(engine.pendingForRunId(childId)).toBeUndefined();
    engine.onSessionEnded("late-sess", "orphan output");
    const parent = await parentRun(repo, "nightly", runId);
    expect(parent.status).toBe("stopped"); // stopped, not overwritten by the orphan
    expect(terminations).toHaveLength(1);
  });

  it("a completed run terminates its persistent session gracefully exactly once", async () => {
    const terminations: any[] = [];
    const { engine } = makeStoppableEngine(terminations, "tok-done");
    const { runId } = engine.startRunFor(promptAutomation("nightly", "x"))!;
    await flushSpawn();
    engine.onSessionRegistered("sess-done", repo);
    engine.onSessionEnded("sess-done", "Found regressions.");

    expect(terminations).toEqual([{ sessionId: "sess-done", spawnToken: "tok-done", graceful: true }]);
    expect((await parentRun(repo, "nightly", runId)).status).toBe("done");

    // A subsequent end signal must not re-finalize or re-terminate.
    engine.onSessionEnded("sess-done", "duplicate");
    expect(terminations).toHaveLength(1);
  });

  it("stopRun on an unknown/finalized run is a no-op returning false", async () => {
    const engine = makeEngine([]);
    expect(await engine.stopRun("does-not-exist")).toBe(null);
  });

  it("arms valid automations via start()", async () => {
    const calls: any[] = [];
    const engine = makeEngine(calls);
    promptAutomation("nightly", "x");
    engine.start();
    expect(engine.scheduler.armedKeys()).toContain(keyOf("folder", repo, "nightly"));
    engine.dispose();
  });
});

// See change: finalize-automation-run-on-session-death.
describe("session-death finalize + stale-run reaper", () => {
  const flushSpawn = async () => { await Promise.resolve(); await Promise.resolve(); };

  function makeReaperEngine(nowRef: { v: number }, maxRunAgeMs = 1000) {
    const terminations: any[] = [];
    const engine = createEngine({
      spawnSession: async () => ({ success: true, spawnToken: "tok" }),
      abortSpawnedRun: async (a) => { terminations.push(a); return true; },
      listScopes: () => [{ base: repo, scope: "folder" }],
      config: () => ({ defaultVisibility: "hidden", retention: 100, scanFolder: true, scanGlobal: false, maxRunAgeMs }),
      aliases: () => mapAliases(({ fast: "m" })),
      now: () => nowRef.v,
      warn: () => {},
    });
    return { engine, terminations };
  }

  it("3.1/3.5: session death with no buffered result finalizes error + frees the skip slot", async () => {
    const engine = makeEngine([]);
    const a = promptAutomation("pull", "x"); // concurrency: skip
    engine.runner.fire(a);
    await flushSpawn();
    const key = keyOf("folder", repo, "pull");
    const runId = engine.runner.activeRunId(key)!;
    expect(runId).toBeTruthy();
    engine.onSessionRegistered("sess-1", repo);

    // A second fire is dropped by skip while the run is active.
    engine.runner.fire(a);
    expect(await listRunsFlushed(repo, "pull")).toHaveLength(1);

    // Session dies before any terminal event crosses the bridge.
    engine.onSessionDeath("sess-1", "");
    const parent = await parentRun(repo, "pull", runId);
    expect(parent.status).toBe("error");
    expect((await readChildRuns(repo, parent))[0]!.error).toContain("session ended before completion");
    expect(engine.runner.activeRunId(key)).toBeNull();

    // Slot freed → the next fire is no longer wedged.
    engine.runner.fire(a);
    await flushSpawn();
    expect(await listRunsFlushed(repo, "pull")).toHaveLength(2);
  });

  it("3.1: session death WITH a buffered result finalizes done", async () => {
    const engine = makeEngine([]);
    const { runId } = engine.startRunFor(promptAutomation("pull", "x"))!;
    engine.onSessionRegistered("sess-1", repo);
    engine.onSessionDeath("sess-1", "- partial finding before teardown");
    const parent = await parentRun(repo, "pull", runId);
    expect(parent.status).toBe("done");
    const child = (await readChildRuns(repo, parent))[0]!;
    expect(fs.readFileSync(path.join(child.dir, "result.md"), "utf-8")).toContain("partial finding");
  });

  it("3.2: a forwarded completion / agent_end after session-death finalize is a no-op", async () => {
    const engine = makeEngine([]);
    const { runId } = engine.startRunFor(promptAutomation("pull", "x"))!;
    engine.onSessionRegistered("sess-1", repo);
    engine.onSessionDeath("sess-1", "");
    expect(await listRunsFlushed(repo, "pull")).toHaveLength(1);
    expect((await parentRun(repo, "pull", runId)).status).toBe("error");

    // Late agent_end for that session must not re-finalize or duplicate.
    engine.onSessionEnded("sess-1", "late findings");
    // A second death signal is likewise a no-op.
    engine.onSessionDeath("sess-1", "more late findings");
    expect((await parentRun(repo, "pull", runId)).status).toBe("error");
  });

  it("onSessionDeath for an unknown/finalized session is a no-op", async () => {
    const engine = makeEngine([]);
    engine.onSessionDeath("never-existed", "x");
    expect(await listRunsFlushed(repo)).toHaveLength(0);
  });

  it("3.4: reaper reaps an overdue running run + frees its slot; healthy untouched; terminal after reap no-op", async () => {
    const nowRef = { v: Date.now() };
    const { engine } = makeReaperEngine(nowRef, 1000);
    const a = promptAutomation("pull", "x");
    engine.runner.fire(a);
    await flushSpawn();
    const key = keyOf("folder", repo, "pull");
    const runId = engine.runner.activeRunId(key)!;
    engine.onSessionRegistered("sess-1", repo);
    const started = (await readChildRuns(repo, await parentRun(repo, "pull", runId)))[0]!.startedAt;

    // Healthy: within maxAge → untouched.
    nowRef.v = started + 500;
    await engine.reapStaleRuns();
    expect((await parentRun(repo, "pull", runId)).status).toBe("running");
    expect(engine.runner.activeRunId(key)).toBe(runId);

    // Overdue: beyond maxAge → the child is reaped → parent error + slot freed.
    nowRef.v = started + 1001;
    await engine.reapStaleRuns();
    const parent = await parentRun(repo, "pull", runId);
    expect(parent.status).toBe("error");
    expect((await readChildRuns(repo, parent))[0]!.error).toContain("max age");
    expect(engine.runner.activeRunId(key)).toBeNull();

    // A terminal signal after reap is a no-op.
    engine.onSessionEnded("sess-1", "late");
    expect((await parentRun(repo, "pull", runId)).status).toBe("error");
  });

  // test-plan #X6 (add-pending-question-stack): a run waiting on an unanswered
  // question (indefinite wait) is finalized by the reaper, which must also
  // terminate its session so the session's question leaves the stack.
  it("X6: reaping a live run terminates its spawned session (hard kill)", async () => {
    const nowRef = { v: Date.now() };
    const { engine, terminations } = makeReaperEngine(nowRef, 1000);
    engine.runner.fire(promptAutomation("pull", "x"));
    await flushSpawn();
    const runId = engine.runner.activeRunId(keyOf("folder", repo, "pull"))!;
    engine.onSessionRegistered("sess-q", repo);
    const started = (await readChildRuns(repo, await parentRun(repo, "pull", runId)))[0]!.startedAt;

    nowRef.v = started + 500; // healthy: no termination
    await engine.reapStaleRuns();
    expect(terminations).toEqual([]);

    nowRef.v = started + 1001;
    await engine.reapStaleRuns();
    expect((await parentRun(repo, "pull", runId)).status).toBe("error");
    expect(terminations).toHaveLength(1);
    expect(terminations[0]).toMatchObject({ sessionId: "sess-q", spawnToken: "tok" });
    expect(terminations[0].graceful).toBeUndefined();

    await engine.reapStaleRuns(); // already finalized: no second kill
    expect(terminations).toHaveLength(1);
  });

  it("4.1: reaper clears a pre-existing on-disk running orphan with no live context", async () => {
    const nowRef = { v: Date.now() };
    const { engine } = makeReaperEngine(nowRef, 1000);
    // Orphan left by a prior process: a running record, no in-memory context.
    const orphan = storeStartRun(repo, "pull");
    await drainRunStore();
    nowRef.v = orphan.startedAt + 2000;
    await engine.reapStaleRuns();
    const after = (await listRunsFlushed(repo, "pull")).find((r) => r.runId === orphan.runId)!;
    expect(after.status).toBe("error");
    expect(after.error).toContain("max age");
  });

  it("reaper finalizes an orphan PARENT (prior process) whose children are all terminal", async () => {
    const nowRef = { v: Date.now() };
    const { engine } = makeReaperEngine(nowRef, 1000);
    const parent = storeStartParentRun(repo, "pull");
    const child = storeStartChildRun(repo, parent.runId, "pull", { actionLabel: "prompt" });
    await storeFinishRun(repo, child.runId, { status: "error", error: "session died" });
    await drainRunStore();
    nowRef.v = parent.startedAt + 2000;
    await engine.reapStaleRuns();
    const after = (await listRunsFlushed(repo, "pull")).find((r) => r.runId === parent.runId)!;
    expect(after.status).toBe("error");
    expect(after.endedAt).toBeTypeOf("number");
  });

  it("reaper finalizes an orphan parent in the same sweep that reaps its stale child", async () => {
    const nowRef = { v: Date.now() };
    const { engine } = makeReaperEngine(nowRef, 1000);
    const parent = storeStartParentRun(repo, "pull");
    storeStartChildRun(repo, parent.runId, "pull", { actionLabel: "prompt" });
    await drainRunStore();
    nowRef.v = parent.startedAt + 2000;
    await engine.reapStaleRuns();
    expect((await listRunsFlushed(repo, "pull")).find((r) => r.runId === parent.runId)!.status).toBe("error");
  });

  it("reaper leaves a young orphan parent with terminal children alone (within maxAge)", async () => {
    const nowRef = { v: Date.now() };
    const { engine } = makeReaperEngine(nowRef, 1000);
    const parent = storeStartParentRun(repo, "pull");
    const child = storeStartChildRun(repo, parent.runId, "pull", { actionLabel: "prompt" });
    await storeFinishRun(repo, child.runId, { status: "done", result: "ok" });
    await drainRunStore();
    nowRef.v = parent.startedAt + 500;
    await engine.reapStaleRuns();
    expect((await listRunsFlushed(repo, "pull")).find((r) => r.runId === parent.runId)!.status).toBe("running");
  });

  it("reaper is disabled when maxRunAgeMs <= 0", async () => {
    const nowRef = { v: Date.now() };
    const { engine } = makeReaperEngine(nowRef, 0);
    const orphan = storeStartRun(repo, "pull");
    await drainRunStore();
    nowRef.v = orphan.startedAt + 10_000_000;
    await engine.reapStaleRuns();
    expect((await listRunsFlushed(repo, "pull")).find((r) => r.runId === orphan.runId)!.status).toBe("running");
  });
});

// ── Fan-out: parent aggregate, isolation, stop cascade, reaper ──────────────
// See change: add-automation-concurrent-spawn.
describe("engine fan-out", () => {
  const flushSpawn = async () => { await Promise.resolve(); await Promise.resolve(); };

  function fanoutAutomation(name: string, count: number, concurrency: "skip" | "queue" | "parallel" = "skip"): DiscoveredAutomation {
    const dir = path.join(repo, ".pi", "automation", name);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, "prompt.md"), "do it");
    return {
      name, scope: "folder", dir, valid: true,
      config: {
        on: { kind: "schedule", cron: "* * * * *" },
        action: { kind: "prompt", prompt: "./prompt.md", count },
        model: "@fast", mode: "local", sandbox: "workspace-write", concurrency,
      },
    };
  }

  it("4.6: over-bound fire records a truncation warning naming the bound + count not spawned", async () => {
    const engine = makeEngine([]); // default bound 4
    const r = engine.startRunFor(fanoutAutomation("wide", 10))!;
    const parent = await parentRun(repo, "wide", r.runId);
    expect(parent.children).toHaveLength(4);
    expect(parent.warning).toContain("4");
    expect(parent.warning).toContain("6");
  });

  it("4.7: parent aggregates done with summed findings", async () => {
    const engine = makeEngine([]);
    const r = engine.startRunFor(fanoutAutomation("agg", 3))!;
    const kids = await children(repo, "agg", r.runId);
    engine.onSessionRegisteredForRun("s0", kids[0]!.runId);
    engine.onSessionRegisteredForRun("s1", kids[1]!.runId);
    engine.onSessionRegisteredForRun("s2", kids[2]!.runId);
    engine.onSessionEnded("s0", "- a\n- b");           // 2
    engine.onSessionEnded("s1", "prose, no bullets");  // 0
    engine.onSessionEnded("s2", "- a\n- b\n- c\n- d\n- e"); // 5
    const parent = await parentRun(repo, "agg", r.runId);
    expect(parent.status).toBe("done");
    expect(parent.findings).toBe(7);
  });

  it("4.8: parent aggregates error when any child errors", async () => {
    const engine = makeEngine([]);
    const r = engine.startRunFor(fanoutAutomation("anyerr", 3))!;
    const kids = await children(repo, "anyerr", r.runId);
    engine.onSessionRegisteredForRun("s0", kids[0]!.runId);
    engine.onSessionRegisteredForRun("s1", kids[1]!.runId);
    engine.onSessionRegisteredForRun("s2", kids[2]!.runId);
    engine.onSessionEnded("s0", "- x");
    engine.onSessionDeath("s1", "");   // error (no buffered result)
    engine.onSessionEnded("s2", "- y");
    expect((await parentRun(repo, "anyerr", r.runId)).status).toBe("error");
  });

  it("4.9: parent aggregates stopped when every child was stopped", async () => {
    const engine = makeEngine([]);
    const r = engine.startRunFor(fanoutAutomation("allstop", 3))!;
    const kids = await children(repo, "allstop", r.runId);
    kids.forEach((k, i) => engine.onSessionRegisteredForRun(`s${i}`, k.runId));
    await engine.stopRun(r.runId); // parent stop cascades to all
    expect((await parentRun(repo, "allstop", r.runId)).status).toBe("stopped");
  });

  it("4.10: parent aggregates done for mixed stopped/done (no error)", async () => {
    const engine = makeEngine([]);
    const r = engine.startRunFor(fanoutAutomation("mixed", 3))!;
    const kids = await children(repo, "mixed", r.runId);
    kids.forEach((k, i) => engine.onSessionRegisteredForRun(`s${i}`, k.runId));
    engine.onSessionEnded("s0", "- x");
    await engine.stopRun(kids[1]!.runId); // one child stopped
    engine.onSessionEnded("s2", "- y");
    expect((await parentRun(repo, "mixed", r.runId)).status).toBe("done");
  });

  it("4.11: parent stays running until the last child finalizes", async () => {
    const engine = makeEngine([]);
    const r = engine.startRunFor(fanoutAutomation("last", 3))!;
    const kids = await children(repo, "last", r.runId);
    kids.forEach((k, i) => engine.onSessionRegisteredForRun(`s${i}`, k.runId));
    engine.onSessionEnded("s0", "- x");
    engine.onSessionEnded("s1", "- y");
    expect((await parentRun(repo, "last", r.runId)).status).toBe("running");
    engine.onSessionEnded("s2", "- z");
    expect((await parentRun(repo, "last", r.runId)).status).toBe("done");
  });

  it("4.12: a child spawn failure is isolated from its siblings", async () => {
    let n = 0;
    const engine = createEngine({
      spawnSession: async () => {
        n++;
        return n === 2 ? { success: false, message: "spawn boom" } : { success: true, spawnToken: `t${n}` };
      },
      listScopes: () => [{ base: repo, scope: "folder" }],
      config: () => ({ defaultVisibility: "hidden", retention: 100, defaultModel: "m", scanFolder: true, scanGlobal: false, maxRunAgeMs: 30 * 60 * 1000 }),
      aliases: () => mapAliases(({ fast: "m" })),
      warn: () => {},
    });
    const r = engine.startRunFor(fanoutAutomation("iso", 3))!;
    const kidIds = (await children(repo, "iso", r.runId)).map((k) => k.runId);
    await flushSpawn();
    const after = await children(repo, "iso", r.runId);
    expect(after[1]!.status).toBe("error"); // 2nd spawn failed
    expect(after[0]!.status).toBe("running");
    expect(after[2]!.status).toBe("running");
    // Siblings finalize on their own signals; parent errors (one child errored).
    engine.onSessionRegisteredForRun("s0", kidIds[0]!);
    engine.onSessionRegisteredForRun("s2", kidIds[2]!);
    engine.onSessionEnded("s0", "- x");
    engine.onSessionEnded("s2", "- y");
    expect((await parentRun(repo, "iso", r.runId)).status).toBe("error");
  });

  it("4.14: a child session death finalizes only that child", async () => {
    const engine = makeEngine([]);
    const r = engine.startRunFor(fanoutAutomation("death", 3))!;
    const kids = await children(repo, "death", r.runId);
    kids.forEach((k, i) => engine.onSessionRegisteredForRun(`s${i}`, k.runId));
    engine.onSessionDeath("s1", "- buffered"); // done via buffered
    const after = await children(repo, "death", r.runId);
    expect(after[1]!.status).toBe("done");
    expect(after[0]!.status).toBe("running");
    expect(after[2]!.status).toBe("running");
    expect((await parentRun(repo, "death", r.runId)).status).toBe("running");
  });

  it("4.15: parent finalization is idempotent against a late child signal", async () => {
    const engine = makeEngine([]);
    const r = engine.startRunFor(fanoutAutomation("idem", 2))!;
    const kids = await children(repo, "idem", r.runId);
    engine.onSessionRegisteredForRun("s0", kids[0]!.runId);
    engine.onSessionRegisteredForRun("s1", kids[1]!.runId);
    engine.onSessionEnded("s0", "- a");
    engine.onSessionEnded("s1", "- b");
    const before = JSON.stringify(await parentRun(repo, "idem", r.runId));
    engine.onSessionEnded("s1", "late duplicate");
    expect(JSON.stringify(await parentRun(repo, "idem", r.runId))).toBe(before);
  });

  it("F3: every child of a fire is stamped with one effective visibility", async () => {
    const calls: any[] = [];
    const engine = makeEngine(calls);
    const base = fanoutAutomation("vis", 3);
    const withVis: DiscoveredAutomation = { ...base, config: { ...base.config!, visibility: "shown" } };
    engine.startRunFor(withVis);
    expect(calls).toHaveLength(3);
    expect(calls.every((c) => c.pluginRef.automationRun.visibility === "shown")).toBe(true);
  });

  it("4.17: all children spawn regardless of concurrency policy", async () => {
    const calls: any[] = [];
    const engine = makeEngine(calls);
    const r = engine.startRunFor(fanoutAutomation("wide4", 4, "skip"))!;
    const kids = await children(repo, "wide4", r.runId);
    expect(kids).toHaveLength(4);
    expect(kids.every((k) => k.status === "running")).toBe(true);
    await flushSpawn();
    expect(calls).toHaveLength(4);
  });

  it("5.5/X10: a stop inside the spawn window aborts on token arrival", async () => {
    const terminations: any[] = [];
    let resolveSpawn!: (v: { success: boolean; spawnToken?: string }) => void;
    const engine = createEngine({
      spawnSession: () => new Promise((res) => { resolveSpawn = res; }),
      abortSpawnedRun: async (a) => { terminations.push(a); return true; },
      listScopes: () => [{ base: repo, scope: "folder" }],
      config: () => ({ defaultVisibility: "hidden", retention: 100, defaultModel: "m", scanFolder: true, scanGlobal: false, maxRunAgeMs: 30 * 60 * 1000 }),
      aliases: () => mapAliases(({ fast: "m" })),
      warn: () => {},
    });
    const r = engine.startRunFor(fanoutAutomation("win", 1))!;
    // spawn has NOT resolved: no sessionId, no spawnToken yet.
    expect(await engine.stopRun(r.runId)).toBe("unconfirmed");
    resolveSpawn({ success: true, spawnToken: "tok-w" });
    await flushSpawn();
    expect(terminations).toContainEqual({ spawnToken: "tok-w" });
    expect((await parentRun(repo, "win", r.runId)).status).toBe("stopped");
  });

  it("5.6/X11: a stop racing a child's session-end finalizes each once", async () => {
    const engine = makeEngine([]);
    const r = engine.startRunFor(fanoutAutomation("race", 2))!;
    const kids = await children(repo, "race", r.runId);
    engine.onSessionRegisteredForRun("s0", kids[0]!.runId);
    engine.onSessionRegisteredForRun("s1", kids[1]!.runId);
    engine.onSessionEnded("s0", "- a");        // child0 done
    await engine.stopRun(r.runId);             // cascades to the live child1 only
    engine.onSessionEnded("s1", "late");       // no-op, already stopped
    const parent = await parentRun(repo, "race", r.runId);
    expect(parent.status).toBe("done");        // [done, stopped] → done
    expect(typeof parent.endedAt).toBe("number");
    const after = await children(repo, "race", r.runId);
    expect(after[0]!.status).toBe("done");
    expect(after[1]!.status).toBe("stopped");
  });
});

// ── Fan-out reaper (child-aware) ────────────────────────────────────────────
// See change: add-automation-concurrent-spawn.
describe("engine fan-out reaper", () => {
  function fanoutAutomation(name: string, count: number): DiscoveredAutomation {
    const dir = path.join(repo, ".pi", "automation", name);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, "prompt.md"), "do it");
    return {
      name, scope: "folder", dir, valid: true,
      config: {
        on: { kind: "schedule", cron: "* * * * *" },
        action: { kind: "prompt", prompt: "./prompt.md", count },
        model: "@fast", mode: "local", sandbox: "workspace-write", concurrency: "skip",
      },
    };
  }
  function ageRecordOnDisk(dir: string, startedAt: number): void {
    const file = path.join(dir, "run.json");
    const rec = JSON.parse(fs.readFileSync(file, "utf-8"));
    rec.startedAt = startedAt;
    fs.writeFileSync(file, `${JSON.stringify(rec, null, 2)}\n`);
  }
  function reaperEngine(nowRef: { v: number }, maxRunAgeMs = 1000) {
    return createEngine({
      spawnSession: async () => ({ success: true, spawnToken: "tok" }),
      abortSpawnedRun: async () => true,
      listScopes: () => [{ base: repo, scope: "folder" }],
      config: () => ({ defaultVisibility: "hidden", retention: 100, scanFolder: true, scanGlobal: false, maxRunAgeMs }),
      aliases: () => mapAliases(({ fast: "m" })),
      now: () => nowRef.v,
      warn: () => {},
    });
  }

  it("4.19/X12: a stale child is reaped without touching a live sibling", async () => {
    // Live age is the in-memory `ctx.startedAt`, stamped from the engine clock.
    // Clock reads: 1 = bootedAt, 2 = child A's start (10 s in the past), then "now".
    const cur = Date.now();
    let reads = 0;
    const nowRef = { get v() { return ++reads === 2 ? cur - 10_000 : cur; } };
    const engine = reaperEngine(nowRef, 1000);
    const r = engine.startRunFor(fanoutAutomation("reap2", 2))!;
    const kids = await children(repo, "reap2", r.runId);
    engine.onSessionRegisteredForRun("s0", kids[0]!.runId);
    engine.onSessionRegisteredForRun("s1", kids[1]!.runId);
    await engine.reapStaleRuns();
    const after = await children(repo, "reap2", r.runId);
    expect(after[0]!.status).toBe("error"); // reaped
    expect(after[1]!.status).toBe("running");
    expect((await parentRun(repo, "reap2", r.runId)).status).toBe("running");
    // Sibling terminates → parent finalizes.
    engine.onSessionEnded("s1", "- x");
    expect((await parentRun(repo, "reap2", r.runId)).status).toBe("error");
  });

  it("4.20/X13: the reaper never orphan-finalizes a live parent", async () => {
    const nowRef = { v: Date.now() };
    const engine = reaperEngine(nowRef, 1000);
    const r = engine.startRunFor(fanoutAutomation("liveparent", 2))!;
    const kids = await children(repo, "liveparent", r.runId);
    engine.onSessionRegisteredForRun("s0", kids[0]!.runId);
    engine.onSessionRegisteredForRun("s1", kids[1]!.runId);
    // Age the PARENT record; children stay fresh.
    ageRecordOnDisk((await parentRun(repo, "liveparent", r.runId)).dir, nowRef.v - 10_000);
    await engine.reapStaleRuns();
    expect((await parentRun(repo, "liveparent", r.runId)).status).toBe("running");
  });
});

// See change: add-automation-folder-scope-contribution.
describe("folder-scope contributions (union → scan/arm)", () => {
  const extraDirs: string[] = [];
  const tmp = (prefix: string): string => {
    const d = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
    extraDirs.push(d);
    return d;
  };
  afterEach(() => {
    for (const d of extraDirs.splice(0)) fs.rmSync(d, { recursive: true, force: true });
  });

  function writeEnabledAutomation(base: string, name: string): void {
    const dir = path.join(base, ".pi", "automation", name);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, "prompt.md"), "do the thing");
    fs.writeFileSync(
      path.join(dir, "automation.yaml"),
      `on: { kind: schedule, cron: "* * * * *" }\naction: { kind: prompt, prompt: ./prompt.md }\nmodel: "@fast"\nmode: local\n`,
    );
  }

  const contrib = (base: string, id = "acme") => ({ key: `automation.folderscope.${id}`, value: { base } });

  /** Mirror index.ts `folderScopeBases()`: session cwds ∪ collected contributions. */
  function composeBases(
    sessionCwds: string[],
    entries: Array<{ key: string; value: unknown }>,
    opts: { homeDir?: string; warnedKeys?: Set<string> } = {},
  ): string[] {
    const bases = new Set(sessionCwds.filter(Boolean).map((c) => path.resolve(c)));
    for (const b of collectFolderScopeBases(entries, { warn: () => {}, ...opts })) bases.add(b);
    return [...bases];
  }

  function engineForScopes(
    listScopes: () => Array<{ base: string; scope: "folder" | "global" }>,
    scanGlobal = false,
  ) {
    return createEngine({
      spawnSession: async () => ({ success: true, spawnToken: "tok" }),
      listScopes,
      config: () => ({
        defaultVisibility: "hidden",
        retention: 100,
        defaultModel: "anthropic/claude-sonnet-4-5",
        scanFolder: true,
        scanGlobal,
        maxRunAgeMs: 30 * 60 * 1000,
      }),
      aliases: () => mapAliases(({ fast: "anthropic/claude-haiku-4-5" })),
      warn: () => {},
    });
  }

  it("I1: zero-session contributed base is scanned + armed at boot", async () => {
    writeEnabledAutomation(repo, "intake");
    const bases = composeBases([], [contrib(repo)]);
    const engine = engineForScopes(() => bases.map((base) => ({ base, scope: "folder" })));
    engine.start();
    expect(engine.scheduler.armedKeys()).toContain(keyOf("folder", repo, "intake"));
    engine.dispose();
  });

  it("E4/I2: contributed base == session cwd (and trailing slash) dedupes to one scope + one armed key", async () => {
    writeEnabledAutomation(repo, "dedup");
    const bases = composeBases([repo], [contrib(repo, "a"), contrib(`${repo}/`, "b")]);
    expect(bases).toEqual([path.resolve(repo)]);
    const engine = engineForScopes(() => bases.map((base) => ({ base, scope: "folder" })));
    engine.start();
    expect(engine.scheduler.armedKeys()).toEqual([keyOf("folder", repo, "dedup")]);
    engine.dispose();
  });

  it("E7 (test-plan #E6): contributed base == home dir arms under global only, never as folder", async () => {
    const home = tmp("auto-home-");
    writeEnabledAutomation(home, "homeauto");
    const folderBases = composeBases([], [contrib(home)], { homeDir: home });
    expect(folderBases).toEqual([]); // home dropped from the folder set
    const engine = engineForScopes(
      () => [
        { base: home, scope: "global" },
        ...folderBases.map((base) => ({ base, scope: "folder" as const })),
      ],
      true,
    );
    engine.start();
    const keys = engine.scheduler.armedKeys();
    expect(keys).toContain(keyOf("global", home, "homeauto"));
    expect(keys).not.toContain(keyOf("folder", home, "homeauto"));
    engine.dispose();
  });

  it("I3: a nav pin that is NOT contributed is never scoped or armed", async () => {
    const pinned = tmp("auto-pin-");
    writeEnabledAutomation(pinned, "pinned");
    // Only the contribution axis feeds scopes — the pinned dir is absent from entries.
    const bases = composeBases([], []);
    expect(bases).not.toContain(path.resolve(pinned));
    const engine = engineForScopes(() => bases.map((base) => ({ base, scope: "folder" })));
    engine.start();
    expect(engine.scheduler.armedKeys()).not.toContain(keyOf("folder", pinned, "pinned"));
    engine.dispose();
  });

  it("S1: a post-boot zero-session live-add is not armed until a re-arm trigger fires", async () => {
    const late = tmp("auto-late-");
    writeEnabledAutomation(late, "late");
    const entries: Array<{ key: string; value: unknown }> = [];
    const engine = engineForScopes(() =>
      composeBases([], entries).map((base) => ({ base, scope: "folder" })),
    );
    engine.start();
    expect(engine.scheduler.armedKeys()).toEqual([]);
    // Contribution published AFTER boot, zero sessions, no watched-file change.
    entries.push(contrib(late));
    expect(engine.scheduler.armedKeys()).toEqual([]); // documented boundary: no re-arm trigger
    // A later trigger (refresh) does arm it — proving the boundary, not a defect.
    engine.refresh();
    expect(engine.scheduler.armedKeys()).toContain(keyOf("folder", late, "late"));
    engine.dispose();
  });

  // ── Identity = scope + discovered path. See change: fix-automation-key-collision.
  describe("identity: scope + discovered path", () => {
    afterEach(() => { vi.useRealTimers(); });

    function countingEngine(scopes: Array<{ base: string; scope: "folder" | "global" }>, calls: unknown[]) {
      return createEngine({
        spawnSession: async (o) => { calls.push(o); return { success: true, spawnToken: `tok-${calls.length}` }; },
        listScopes: () => scopes,
        config: () => ({
          defaultVisibility: "hidden", retention: 100, defaultModel: "anthropic/claude-sonnet-4-5",
          scanFolder: true, scanGlobal: true, maxRunAgeMs: 30 * 60 * 1000,
        }),
        aliases: () => mapAliases(({ fast: "anthropic/claude-haiku-4-5" })),
        warn: () => {},
      });
    }

    async function fireOnePeriod(engine: ReturnType<typeof countingEngine>): Promise<void> {
      vi.useFakeTimers();
      vi.setSystemTime(new Date(2026, 5, 19, 10, 30, 0));
      engine.start();
      await vi.advanceTimersByTimeAsync(60_000);
      await vi.advanceTimersByTimeAsync(0);
    }

    it.skipIf(process.platform === "win32")("E5: identity is the discovered path — a symlinked spelling is a second definition", async () => {
      const real = fs.realpathSync(tmp("auto-real-"));
      writeEnabledAutomation(real, "deploy");
      const link = path.join(tmp("auto-linkdir-"), "L");
      fs.symlinkSync(real, link);
      const calls: unknown[] = [];
      const engine = countingEngine([{ base: real, scope: "folder" }, { base: link, scope: "folder" }], calls);
      await fireOnePeriod(engine);
      expect(engine.scheduler.armedKeys().sort()).toEqual(
        [keyOf("folder", real, "deploy"), keyOf("folder", link, "deploy")].sort(),
      );
      expect(calls).toHaveLength(2); // one fire per armed definition for the occurrence
      engine.dispose();
    });

    it("E7 (task 2.15): same name across global and folder scopes arms both and fires each once", async () => {
      const home = tmp("auto-home7-");
      const proj = tmp("auto-proj7-");
      writeEnabledAutomation(home, "sync");
      writeEnabledAutomation(proj, "sync");
      const calls: unknown[] = [];
      const engine = countingEngine([{ base: home, scope: "global" }, { base: proj, scope: "folder" }], calls);
      await fireOnePeriod(engine);
      expect(engine.scheduler.armedKeys().sort()).toEqual(
        [keyOf("global", home, "sync"), keyOf("folder", proj, "sync")].sort(),
      );
      expect(calls).toHaveLength(2);
      engine.dispose();
    });
  });
});

// ── Orphan definition + honest live Stop outcomes ───────────────────────────
// See change: polish-automation-board (design D1, D4).
describe("engine orphan definition + live stop outcomes", () => {
  const flush = async () => { await Promise.resolve(); await Promise.resolve(); };
  const cfg = () => ({ defaultVisibility: "hidden" as const, retention: 100, defaultModel: "m", scanFolder: true, scanGlobal: false, maxRunAgeMs: 30 * 60 * 1000 });

  // test-plan #E1 — decision table: status × tracked × startedAt vs bootedAt.
  it("E1: orphaned only for running ∧ untracked ∧ started before boot", async () => {
    const BOOT = 1_000_000;
    const engine = createEngine({
      spawnSession: async () => ({ success: true, spawnToken: "tok" }),
      listScopes: () => [{ base: repo, scope: "folder" }],
      config: cfg,
      aliases: () => mapAliases(({ fast: "m" })),
      warn: () => {},
      now: () => BOOT,
    });
    expect(engine.bootedAt).toBe(BOOT);
    const { runId } = engine.startRunFor(promptAutomation("tracked", "x"))!;
    await flush();
    const trackedId = (await children(repo, "tracked", runId))[0]!.runId;
    expect(engine.isTracked(trackedId)).toBe(true);
    expect(engine.isTracked(runId)).toBe(true); // live parent counter
    expect(engine.isTracked("never-seen")).toBe(false);

    const rows: Array<[string, "running" | "done", boolean, number, boolean]> = [];
    for (const status of ["running", "done"] as const) {
      for (const tracked of [true, false]) {
        for (const startedAt of [BOOT - 1, BOOT]) {
          rows.push([tracked ? trackedId : "untracked-id", status, tracked, startedAt,
            status === "running" && !tracked && startedAt < BOOT]);
        }
      }
    }
    expect(rows).toHaveLength(8);
    for (const [id, status, , startedAt, expected] of rows) {
      expect(engine.isOrphaned({ runId: id, status, startedAt })).toBe(expected);
    }
    expect(rows.filter((r) => r[4])).toHaveLength(1);
    engine.dispose();
  });

  // test-plan #X7 — spawn-window stop: nothing verified yet → `unconfirmed`,
  // and the record says why once the spawn continuation finalizes.
  it("X7: a stop before any session/token is unconfirmed; the record reason says so", async () => {
    let resolveSpawn!: (r: { success: boolean; spawnToken?: string }) => void;
    const aborts: unknown[] = [];
    const engine = createEngine({
      spawnSession: () => new Promise((r) => { resolveSpawn = r; }),
      abortSpawnedRun: async (a) => { aborts.push(a); return true; },
      listScopes: () => [{ base: repo, scope: "folder" }],
      config: cfg,
      aliases: () => mapAliases(({ fast: "m" })),
      warn: () => {},
    });
    const { runId } = engine.startRunFor(promptAutomation("window", "x"))!;
    const childId = (await children(repo, "window", runId))[0]!.runId;
    expect(await engine.stopRun(childId)).toBe("unconfirmed");
    expect((await children(repo, "window", runId))[0]!.status).toBe("running"); // deferred
    resolveSpawn({ success: true, spawnToken: "tok-late" });
    await flush();
    const child = (await children(repo, "window", runId))[0]!;
    expect(child.status).toBe("stopped");
    expect(child.error).toContain("before the session registered");
    expect(aborts).toHaveLength(1);
    engine.dispose();
  });

  // test-plan #X8 — a registered run whose kill the host cannot verify.
  function registeredEngine(outcome: "confirmed-dead" | "unconfirmed" | undefined) {
    const engine = createEngine({
      spawnSession: async () => ({ success: true, spawnToken: "tok-x8" }),
      abortSpawnedRun: async ({ onResult }) => {
        if (outcome) onResult?.({ outcome });
        return outcome === "confirmed-dead";
      },
      listScopes: () => [{ base: repo, scope: "folder" }],
      config: cfg,
      aliases: () => mapAliases(({ fast: "m" })),
      warn: () => {},
    });
    return engine;
  }

  it("X8: an unverifiable kill is unconfirmed and the record says the process may still be running", async () => {
    const engine = registeredEngine("unconfirmed");
    const { runId } = engine.startRunFor(promptAutomation("x8", "x"))!;
    await flush();
    const childId = (await children(repo, "x8", runId))[0]!.runId;
    engine.onSessionRegisteredForRun("sess-x8", childId);
    expect(await engine.stopRun(childId)).toBe("unconfirmed");
    const child = (await children(repo, "x8", runId))[0]!;
    expect(child.status).toBe("stopped");
    expect(child.error).toContain("may still be running");
    expect(child.error).not.toBe("stopped by user");
    engine.dispose();
  });

  it("a host-verified kill is `killed` with the plain reason; no onResult call counts as unconfirmed", async () => {
    const killed = registeredEngine("confirmed-dead");
    const a = killed.startRunFor(promptAutomation("k", "x"))!;
    await flush();
    const kid = (await children(repo, "k", a.runId))[0]!.runId;
    killed.onSessionRegisteredForRun("sess-k", kid);
    expect(await killed.stopRun(a.runId)).toBe("killed"); // parent: every child killed
    expect((await children(repo, "k", a.runId))[0]!.error).toBe("stopped by user");
    killed.dispose();

    const silent = registeredEngine(undefined);
    const b = silent.startRunFor(promptAutomation("s", "x"))!;
    await flush();
    const kid2 = (await children(repo, "s", b.runId))[0]!.runId;
    silent.onSessionRegisteredForRun("sess-s", kid2);
    expect(await silent.stopRun(kid2)).toBe("unconfirmed");
    silent.dispose();
  });

  it("concurrent tracked Stops (child + child, parent + child) share one abort and one outcome", async () => {
    let calls = 0;
    const results = ["unconfirmed", "confirmed-dead"] as const;
    const engine = createEngine({
      spawnSession: async () => ({ success: true, spawnToken: "tok-dup" }),
      abortSpawnedRun: async ({ onResult }) => {
        const r = results[calls++] ?? "confirmed-dead";
        await flush();
        onResult?.({ outcome: r });
        return r === "confirmed-dead";
      },
      listScopes: () => [{ base: repo, scope: "folder" }],
      config: cfg,
      aliases: () => mapAliases(({ fast: "m" })),
      warn: () => {},
    });
    const { runId } = engine.startRunFor(promptAutomation("dup", "x"))!;
    await flush();
    const childId = (await children(repo, "dup", runId))[0]!.runId;
    engine.onSessionRegisteredForRun("sess-dup", childId);
    const outs = await Promise.all([engine.stopRun(childId), engine.stopRun(runId), engine.stopRun(childId)]);
    expect(calls).toBe(1);
    expect(outs).toEqual(["unconfirmed", "unconfirmed", "unconfirmed"]);
    expect((await children(repo, "dup", runId))[0]!.error).toContain("may still be running");
    engine.dispose();
  });
});

// See change: reduce-server-main-thread-work (refresh summary logs only changes).
describe("refresh logs only changes", () => {
  function write(name: string): string {
    const dir = path.join(repo, ".pi", "automation", name);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, "prompt.md"), "do the thing");
    fs.writeFileSync(
      path.join(dir, "automation.yaml"),
      `on: { kind: schedule, cron: "* * * * *" }\naction: { kind: prompt, prompt: ./prompt.md }\nmodel: "@fast"\nmode: local\n`,
    );
    return dir;
  }

  it("logs the summary on add, remove and scope-count change only", () => {
    const logs: string[] = [];
    const extra = fs.mkdtempSync(path.join(os.tmpdir(), "auto-refresh-"));
    const scopes = [{ base: repo, scope: "folder" as const }];
    const engine = createEngine({
      spawnSession: async () => ({ success: true, spawnToken: "tok" }),
      listScopes: () => scopes,
      config: () => ({
        defaultVisibility: "hidden",
        retention: 100,
        scanFolder: true,
        scanGlobal: false,
        maxRunAgeMs: 30 * 60 * 1000,
      }),
      aliases: () => mapAliases({ fast: "m" }),
      log: (m: string) => logs.push(m),
      warn: () => {},
    });
    const summaries = () => logs.filter((l) => /\[engine\] armed \d+ automation/.test(l));
    try {
      const dir = write("one");
      engine.refresh();
      engine.refresh();
      expect(summaries()).toHaveLength(1);

      write("two");
      engine.refresh();
      expect(summaries()).toHaveLength(2);

      fs.rmSync(dir, { recursive: true, force: true });
      engine.refresh();
      expect(summaries()).toHaveLength(3);

      scopes.push({ base: extra, scope: "folder" as const });
      engine.refresh();
      expect(summaries()).toHaveLength(4);
      engine.refresh();
      expect(summaries()).toHaveLength(4);
    } finally {
      engine.dispose();
      fs.rmSync(extra, { recursive: true, force: true });
    }
  });
});
