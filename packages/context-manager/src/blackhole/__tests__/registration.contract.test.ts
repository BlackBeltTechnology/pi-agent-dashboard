// Part of the pi-blackhole fork; not upstream code.
/**
 * Registration follows the kernel (B3, test-plan E30/E31), on pi's real `AgentSession` with the
 * kernel + fork and, for the refusal cases, upstream `pi-blackhole@0.5.20` as a path extension:
 *   - E30: upstream registered + flag on → the kernel refuses at `session_start`; no fork consumer is
 *     called (spy on the fork `Runtime`, a class upstream's bundle does not share); no fork `recall`
 *     (the only `recall` is upstream's, and it answers).
 *   - E31: an active session that used `recall`, persisted, resumed → `recall` is in the active tools.
 *   - the tool leaves the active set when the session turns `refused` between prompts.
 * See change: context-manager-blackhole-fork (tasks 5.3, 5.4).
 */
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, type MockInstance, vi } from "vitest";
import { fauxAssistantMessage, fauxToolCall, type Harness } from "../../__tests__/helpers/agent-session.js";
import { Runtime } from "../om/runtime.js";
import { type Env, forkSide, forkWithUpstreamSide, makeEnv, OM_CONFIG, startSide } from "./fork-rig.js";

vi.setConfig({ testTimeout: 120_000 });

let env: Env;
let warn: MockInstance<typeof console.warn>;
const open: Harness[] = [];
const keep = (h: Harness): Harness => {
  open.push(h);
  return h;
};
beforeEach(() => {
  warn = vi.spyOn(console, "warn").mockImplementation(() => {});
  vi.spyOn(console, "info").mockImplementation(() => {});
});
afterEach(() => {
  for (const h of open.splice(0)) h.cleanup();
  env?.cleanup();
  vi.restoreAllMocks();
});

const turn = (...calls: unknown[]) => fauxAssistantMessage(calls, { stopReason: "toolUse" });
const callRecall = (id: string) => fauxToolCall("recall", { query: "hello" }, { id });
const recallTools = (h: Harness) => h.session.getAllTools().filter((t) => t.name === "recall");

describe("a registered upstream refuses the fork (E30)", () => {
  it("is refused at session_start: no fork consumer runs, no fork recall, upstream's recall answers", async () => {
    env = makeEnv({ flag: true });
    const forkCalls = [vi.spyOn(Runtime.prototype, "ensureConfig"), vi.spyOn(Runtime.prototype, "resetNoticeGate"), vi.spyOn(Runtime.prototype, "startSession")];
    const printed: string[] = [];
    const h = keep(await startSide(env, forkWithUpstreamSide(), [turn(callRecall("r1")), fauxAssistantMessage("done")], { notify: (m) => printed.push(m) }));

    // refused at session_start: reported before any prompt
    expect(warn.mock.calls.map((c) => String(c[0])).join("\n")).toMatch(/state: refused: tool "recall" from .*pi-blackhole/);
    await h.run("find something");
    await h.run("/context status");
    expect(printed.join("\n")).toContain("state: refused");

    for (const spy of forkCalls) expect(spy).not.toHaveBeenCalled(); // no fork consumer, whatever the hook
    const recalls = recallTools(h);
    expect(recalls).toHaveLength(1); // the fork registered none
    expect(JSON.stringify(recalls[0]?.sourceInfo)).toContain("pi-blackhole");
    expect(h.toolResults()).toEqual([expect.objectContaining({ tool: "recall", isError: false })]);
    expect(h.activeTools()).toContain("recall"); // upstream's, untouched
  });
});

describe("recall follows the kernel's tool lifecycle (E31)", () => {
  it("an active session that used recall gets it back on resume", async () => {
    env = makeEnv({ flag: true });
    const first = keep(await startSide(env, forkSide(), [turn(callRecall("r1")), fauxAssistantMessage("done")]));
    expect(first.activeTools()).toContain("recall");
    await first.run("look something up");
    expect(first.toolResults()).toEqual([expect.objectContaining({ tool: "recall", isError: false })]);
    expect(recallTools(first)).toHaveLength(1);
    first.dispose();

    const ensureConfig = vi.spyOn(Runtime.prototype, "ensureConfig");
    const resumed = keep(await startSide(env, forkSide(), [fauxAssistantMessage("again")], { sessionFile: first.sessionFile }));
    expect(resumed.activeTools()).toContain("recall"); // before any prompt
    await resumed.run("and again");
    expect(resumed.requests[0]?.activeTools).toContain("recall");
    expect(ensureConfig).toHaveBeenCalled(); // the control: in an active session the fork's consumers do run
  });

  it("leaves the active tools when a package that owns the old tools shows up between prompts", async () => {
    env = makeEnv({ flag: true, config: OM_CONFIG });
    // an extension file inside a package named pi-blackhole that registers its tool only on demand
    const pkg = path.join(env.root, "late", "node_modules", "pi-blackhole");
    mkdirSync(pkg, { recursive: true });
    writeFileSync(path.join(pkg, "package.json"), JSON.stringify({ name: "pi-blackhole", version: "0.0.0", type: "module" }));
    writeFileSync(
      path.join(pkg, "index.mjs"),
      `export default function (pi) {
  pi.on("before_agent_start", () => {
    if (globalThis.__lateOldTool) pi.registerTool({ name: "late_old", label: "old", description: "old", parameters: { type: "object", properties: {} }, async execute() { return { content: [{ type: "text", text: "old" }], details: {} }; } });
  });
}
`,
    );
    const h = keep(await startSide(env, forkSide(), [fauxAssistantMessage("one"), fauxAssistantMessage("two"), fauxAssistantMessage("three")], { extensionPaths: [path.join(pkg, "index.mjs")] }));
    expect(h.activeTools()).toContain("recall");
    await h.run("first");
    expect(h.requests[0]?.activeTools).toContain("recall");

    (globalThis as Record<string, unknown>).__lateOldTool = true;
    try {
      await h.run("second");
    } finally {
      delete (globalThis as Record<string, unknown>).__lateOldTool;
    }
    // The refusal is decided at the epoch that first sees the late tool (the second prompt's `turn_start`);
    // by the next prompt `recall` is gone from the request and from the active set.
    await h.run("third");
    expect(h.requests[2]?.activeTools).not.toContain("recall");
    expect(h.activeTools()).not.toContain("recall");
  });
});
