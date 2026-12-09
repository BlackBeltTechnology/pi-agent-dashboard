// Part of the pi-blackhole fork; not upstream code.
/**
 * The fork's commands as `/context` subcommands (B3), end to end through pi's command dispatch on a
 * real `AgentSession` (kernel harness): the kernel's `/context` command routes `<name> [args]` to the
 * subcommand the fork registered, only in an `active` session.
 *   - E32: `/context memory off` switches observational memory off for this session only: the observer
 *     is not launched on a turn above `observeAfterTokens`, no config file is written, the output names
 *     the dashboard setting. (The handler-level cases are in `memory-command.test.ts`.)
 *   - E33: in a `refused` session `/context memory` names the state and the handler is not called.
 * See change: context-manager-blackhole-fork (tasks 5.5, 5.6).
 */
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Harness } from "../../__tests__/helpers/agent-session.js";
import { Runtime } from "../om/runtime.js";
import { bigPrompt, dispatcher, type Env, forkSide, forkWithUpstreamSide, makeEnv, OM_CONFIG, startSide, stateFiles } from "./fork-rig.js";

vi.setConfig({ testTimeout: 120_000 });

let env: Env;
const open: Harness[] = [];
const keep = (h: Harness): Harness => {
  open.push(h);
  return h;
};
beforeEach(() => {
  vi.spyOn(console, "warn").mockImplementation(() => {});
  vi.spyOn(console, "info").mockImplementation(() => {});
});
afterEach(() => {
  for (const h of open.splice(0)) h.cleanup();
  env?.cleanup();
  vi.restoreAllMocks();
});

const AUTO = { ...OM_CONFIG, compaction: "auto", compactAfterTokens: 500_000 };
const settle = (): Promise<void> => new Promise((r) => setTimeout(r, 700));

describe("/context memory off|on (E32)", () => {
  it("off: no observer on a turn above observeAfterTokens, no config written, the dashboard setting named", async () => {
    env = makeEnv({ flag: true, config: AUTO });
    const configFile = path.join(env.agentDir, "pi-blackhole", "pi-blackhole-config.json");
    const config = readFileSync(configFile, "utf8");
    const printed: string[] = [];
    const d = dispatcher();
    const h = keep(await startSide(env, forkSide(), d.script(), { notify: (m) => printed.push(m) }));

    await h.run("/context memory off");
    const out = printed.join("\n");
    expect(out).toContain("disabled for this session only");
    expect(out).toContain("dashboard");

    await h.run(bigPrompt("above the threshold"));
    await h.run(bigPrompt("and again"));
    await settle();
    expect(d.workerRequests).toHaveLength(0); // the observer was never launched
    expect(d.mainRequests).toBe(2);

    // no config file written or changed, anywhere
    expect(readFileSync(configFile, "utf8")).toBe(config);
    expect(existsSync(path.join(env.root, "work", ".pi", "pi-blackhole-config.json"))).toBe(false);
    expect(stateFiles(env.agentDir).filter((f) => f.endsWith("-config.json"))).toEqual(["pi-blackhole-config.json"]);
  });

  it("control: without the switch the same turn launches the observer; `on` turns it back on", async () => {
    env = makeEnv({ flag: true, config: AUTO });
    const d = dispatcher();
    const h = keep(await startSide(env, forkSide(), d.script()));
    await h.run(bigPrompt("above the threshold"));
    await vi.waitFor(() => expect(d.workerRequests.length).toBeGreaterThan(0), { timeout: 15_000 });
    await settle();
    h.dispose();

    const printed: string[] = [];
    const quiet = dispatcher();
    const off = keep(await startSide(env, forkSide(), quiet.script(), { sessionFile: h.sessionFile, notify: (m) => printed.push(m) }));
    await off.run("/context memory off");
    await off.run(bigPrompt("while off"));
    await settle();
    expect(quiet.workerRequests).toHaveLength(0);
    await off.run("/context memory on");
    expect(printed.join("\n")).toContain("enabled for this session");
    await off.run(bigPrompt("back on"));
    await vi.waitFor(() => expect(quiet.workerRequests.length).toBeGreaterThan(0), { timeout: 15_000 });
  });
});

describe("a non-active session prints the state (E33)", () => {
  it("refused: `/context memory` names the state and the handler is not called", async () => {
    env = makeEnv({ flag: true });
    const handler = vi.spyOn(Runtime.prototype, "ensureConfig");
    const printed: string[] = [];
    const h = keep(await startSide(env, forkWithUpstreamSide(), [], { notify: (m) => printed.push(m) }));

    await h.run("/context memory");
    await h.run("/context memory off");
    await h.run("/context compact");
    expect(printed.filter((m) => m.includes("state: refused")).length).toBeGreaterThanOrEqual(3);
    expect(printed.join("\n")).toContain("/context memory does nothing");
    expect(handler).not.toHaveBeenCalled();
  });

  it("active: an unknown subcommand prints the usage line naming the fork's subcommands", async () => {
    env = makeEnv({ flag: true });
    const printed: string[] = [];
    const h = keep(await startSide(env, forkSide(), [], { notify: (m) => printed.push(m) }));
    await h.run("/context bogus");
    expect(printed.join("\n")).toMatch(/usage: \/context status\|compact\|memory\|recall\|export/);
  });
});
