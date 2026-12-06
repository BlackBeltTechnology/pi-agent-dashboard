/**
 * Side-thread capability in `session_register`, replay wiring, and the hidden
 * `dashboard.btw` type on the replay path.
 * test-plan #E16 #X16 (bridge half) (tasks 3.7, 3.19, 3.64). See change: add-btw-side-thread.
 */
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it, vi } from "vitest";
import { handleSessionChange, replaySessionEntries, sendStateSync } from "../session-sync.js";
import { makeBtwHarness } from "./helpers/btw-harness.js";

const SRC = join(dirname(fileURLToPath(import.meta.url)), "..");

afterEach(() => {
  delete process.env.PI_EXT_TEAM_TOOLS;
});

function fakeBc(over: Record<string, unknown> = {}) {
  const send = vi.fn();
  const sessionManager = {
    getSessionId: () => "S1",
    getSessionFile: () => undefined,
    getSessionDir: () => undefined,
    getBranch: () => [],
    getEntries: () => [],
    getCwd: () => process.cwd(),
  };
  const bc: any = {
    pi: { getSessionName: () => undefined, getCommands: () => [], getThinkingLevel: () => undefined },
    connection: { send, certValidation: false },
    sessionId: "S1",
    attachedChange: null,
    cachedCtx: { sessionManager, model: { provider: "faux", id: "faux-1" } },
    cachedModelRegistry: undefined,
    cachedHasUI: false,
    hasRegisteredOnce: true,
    dashboardSpawned: false,
    selfSpawnedPgids: new Set(),
    ...over,
  };
  return { bc, send, sessionManager };
}
const registers = (send: ReturnType<typeof vi.fn>) => send.mock.calls.map((c) => c[0]).filter((m) => m?.type === "session_register");

describe("capability reporting (E16, X16)", () => {
  it("E16: without PI_EXT_TEAM_TOOLS the register carries capabilities.btw === 1 (after hydration)", () => {
    const h = makeBtwHarness();
    const { bc, send } = fakeBc({ btwCapabilities: () => h.ctl.capabilities() });
    h.ctl.hydrate();
    sendStateSync(bc);
    expect(registers(send)[0].capabilities).toEqual({ btw: 1 });
  });

  it("E16: a team-confined bridge omits the capability", () => {
    process.env.PI_EXT_TEAM_TOOLS = "chat";
    const h = makeBtwHarness();
    const { bc, send } = fakeBc({ btwCapabilities: () => h.ctl.capabilities() });
    h.ctl.hydrate();
    sendStateSync(bc);
    expect(registers(send)[0].capabilities).toBeUndefined();
    expect(registers(send)[0]).not.toHaveProperty("capabilities");
  });

  it("X16: before the thread is rebuilt the register has no btw capability; after it, it has", () => {
    const h = makeBtwHarness();
    const { bc, send } = fakeBc({ btwCapabilities: () => h.ctl.capabilities() });
    sendStateSync(bc); // resuming: hydration not done
    h.ctl.hydrate();
    sendStateSync(bc);
    const [before, after] = registers(send);
    expect(before.capabilities?.btw).toBeUndefined();
    expect(after.capabilities).toEqual({ btw: 1 });
  });

  it("the session-switch register (new / fork / resume) carries it too", () => {
    const h = makeBtwHarness();
    h.ctl.hydrate();
    const { bc, send, sessionManager } = fakeBc({ btwCapabilities: () => h.ctl.capabilities() });
    handleSessionChange(bc, { sessionManager, cwd: process.cwd() });
    expect(registers(send)[0].capabilities).toEqual({ btw: 1 });
  });

  it("source guard: every session_register literal in the lifecycle handler and session-sync spreads the capability field", () => {
    for (const file of ["bridge-handlers/lifecycle.ts", "session-sync.ts"]) {
      const source = readFileSync(join(SRC, file), "utf8");
      let from = 0;
      let seen = 0;
      while (true) {
        const at = source.indexOf('type: "session_register"', from);
        if (at === -1) break;
        from = at + 1;
        const end = source.indexOf("\n  });", at);
        expect(source.slice(at, end), `${file}: a session_register omits btwCapabilityField`).toContain("btwCapabilityField(");
        seen++;
      }
      expect(seen).toBeGreaterThan(0);
    }
  });
});

describe("replay wiring", () => {
  it("replay hands ALL session entries to the side-thread snapshot (session-scoped) and never emits a custom_entry for dashboard.btw", () => {
    const h = makeBtwHarness();
    h.ctl.hydrate();
    return (async () => {
      h.queue({ deltas: ["A1"] });
      await h.ask("Q1");
      const all = [...h.entries, { type: "custom", customType: "my-ext.note", data: { n: 1 }, id: "n1" }];
      // The active branch holds only a user message: the btw records sit on another branch.
      const branch = [{ type: "message", id: "m1", message: { role: "user", content: "hi" } }];
      const { bc, send } = fakeBc();
      bc.cachedCtx.sessionManager.getBranch = () => [...branch, all[all.length - 1]];
      bc.cachedCtx.sessionManager.getEntries = () => all;
      replaySessionEntries(bc);
      const forwards = send.mock.calls.map((c) => c[0]).filter((m) => m?.type === "event_forward");
      const snapshots = forwards.filter((m) => m.event.eventType === "btw_state");
      expect(snapshots).toHaveLength(1);
      expect(snapshots[0].event.data.state.thread.turns).toHaveLength(1);
      const customs = forwards.filter((m) => m.event.eventType === "custom_entry").map((m) => m.event.data.customType);
      expect(customs).toEqual(["my-ext.note"]);
    })();
  });
});

describe("bridge wiring guards (source level — bridge.ts / lifecycle.ts are not instantiable in L1)", () => {
  const read = (f: string) => readFileSync(join(SRC, f), "utf8");

  it("session_start rebuilds the thread BEFORE the first session_register of the handler, and sends btw_state after replay_complete", () => {
    const src = read("bridge-handlers/lifecycle.ts");
    const start = src.indexOf("export function registerSessionStart");
    const body = src.slice(start);
    const hydrate = body.indexOf("inst.btw?.hydrate()");
    const register = body.indexOf('type: "session_register"');
    const replayDone = body.indexOf('type: "replay_complete"');
    const state = body.indexOf("inst.btw?.sendState(true)");
    expect(hydrate).toBeGreaterThan(-1);
    expect(hydrate).toBeLessThan(register);
    expect(state).toBeGreaterThan(replayDone);
  });

  it("the bridge routes step 8b to the controller, re-announces state on reconnect and honours shutdown", () => {
    const bridge = read("bridge.ts");
    expect(bridge).toContain("btw: { handlePrompt: (cmd) => inst.btw.handlePrompt(cmd) }");
    expect(bridge).toContain("btwCapabilities: () => inst.btw?.capabilities()");
    const reconnect = bridge.slice(bridge.indexOf("onReconnect:"));
    expect(reconnect.indexOf("inst.btw?.sendState()")).toBeGreaterThan(reconnect.indexOf('type: "replay_complete"'));
    expect(read("bridge-handlers/lifecycle.ts")).toContain("inst.btw?.reset()");
    expect(read("bridge-handlers/dispatch.ts")).toContain('msg.type === "btw_command"');
  });

  it("the controller persists with appendEntry and never with sendMessage", () => {
    const controller = read("btw-controller.ts");
    expect(controller).not.toMatch(/sendMessage\s*[(:]/);
    expect(read("bridge.ts")).toContain("appendEntry: (customType, data) => (pi as any).appendEntry(customType, data)");
  });
});
