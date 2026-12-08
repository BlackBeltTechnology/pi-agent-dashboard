// Activation state machine (test-plan #E3): per-session state, legal and illegal
// edges, lazy resolution without `session_start`.
// See change: context-manager-kernel (task 3.3).
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createKernel } from "../extension.js";
import { createKernelState, getSessionState, type KernelCtx, type KernelPi } from "../state.js";
import { createFakePi, type FakeExtension, type FakePi, fromPiFactory } from "./helpers/fake-pi.js";

let home: string;
let loadDir: string; // the process cwd the factory resolves the flag for
let proj: string; // the session cwd
let prevHome: string | undefined;
let prevEnv: string | undefined;

const setFlag = (dir: string, enabled: boolean): void => {
  mkdirSync(join(dir, ".pi", "dashboard"), { recursive: true });
  writeFileSync(join(dir, ".pi", "dashboard", "context_manager.json"), JSON.stringify({ enabled }));
};

beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), "cm-state-home-"));
  loadDir = mkdtempSync(join(tmpdir(), "cm-state-load-"));
  proj = mkdtempSync(join(tmpdir(), "cm-state-proj-"));
  prevHome = process.env.HOME;
  prevEnv = process.env.PI_CONTEXT_MANAGER;
  process.env.HOME = home;
  delete process.env.PI_CONTEXT_MANAGER;
  setFlag(home, true); // on at load, via the global layer
  vi.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(() => {
  vi.restoreAllMocks();
  if (prevHome === undefined) delete process.env.HOME;
  else process.env.HOME = prevHome;
  if (prevEnv === undefined) delete process.env.PI_CONTEXT_MANAGER;
  else process.env.PI_CONTEXT_MANAGER = prevEnv;
  for (const d of [home, loadDir, proj]) rmSync(d, { recursive: true, force: true });
});

/** An extension standing in for an installed old package; `registerLate` registers its tool on demand. */
const hermes = (late = false): FakeExtension & { registerLate: () => void } => {
  let api: { registerTool: (t: Record<string, unknown>) => void } | undefined;
  const register = (): void => api?.registerTool({ name: "memory_search", description: "m", parameters: {} });
  return {
    name: "hermes",
    sourceInfo: { source: "npm:pi-hermes-memory@0.9.9", path: "/nowhere/hermes/index.ts", origin: "package" },
    factory: (pi) => {
      api = pi as never;
      if (!late) register();
    },
    registerLate: register,
  };
};

const kernel = (skipSessionStart = false): FakeExtension => {
  const factory = createKernel({ loadCwd: loadDir });
  if (!skipSessionStart) return fromPiFactory("kernel", factory);
  // SDK-style: the kernel never sees `session_start`.
  return fromPiFactory("kernel", (pi: never) => {
    const p = pi as { on: (e: string, fn: unknown) => void };
    void factory(
      new Proxy(p, {
        get: (t, k) => (k === "on" ? (e: string, fn: unknown) => e !== "session_start" && t.on(e, fn) : Reflect.get(t, k)),
      }) as never,
    );
  });
};

const key = (pi: FakePi): object => pi.ctx.sessionManager;
const prompt = (pi: FakePi) => pi.beforeAgentStart({ messageType: "user", prompt: "hi" });

describe("state at session start (E3)", () => {
  it("is `active` with the flag on and no old package", async () => {
    const pi = createFakePi({ extensions: [kernel()], cwd: proj });
    await pi.start();
    expect(getSessionState(key(pi))).toBe("active");
  });

  it("is `disabled` when the flag is off for the session cwd", async () => {
    setFlag(proj, false);
    const pi = createFakePi({ extensions: [kernel()], cwd: proj });
    await pi.start();
    expect(getSessionState(key(pi))).toBe("disabled");
  });

  it("is `refused` when an old package's tool is registered", async () => {
    const pi = createFakePi({ extensions: [hermes(), kernel()], cwd: proj });
    await pi.start();
    expect(getSessionState(key(pi))).toBe("refused");
  });
});

describe("legal and illegal edges (E3)", () => {
  it("a mid-session false→true flip leaves the state; the next session picks it up", async () => {
    setFlag(proj, false);
    const pi = createFakePi({ extensions: [kernel()], cwd: proj });
    await pi.start();
    expect(getSessionState(key(pi))).toBe("disabled");

    setFlag(proj, true);
    await prompt(pi);
    await pi.turnStart();
    expect(getSessionState(key(pi))).toBe("disabled"); // never disabled → active within a session

    await pi.reload();
    expect(getSessionState(key(pi))).toBe("active"); // the next session start
  });

  it("a mid-session true→false flip does not move `active` (only overlap degrades it)", async () => {
    const pi = createFakePi({ extensions: [kernel()], cwd: proj });
    await pi.start();
    setFlag(proj, false);
    await prompt(pi);
    await pi.turnStart();
    expect(getSessionState(key(pi))).toBe("active");
  });

  it("`active` → `refused` happens through identity", async () => {
    const late = hermes(true);
    const pi = createFakePi({ extensions: [late, kernel()], cwd: proj });
    await pi.start();
    expect(getSessionState(key(pi))).toBe("active");
    late.registerLate();
    await prompt(pi);
    expect(getSessionState(key(pi))).toBe("refused");
  });

  it("`disabled` does not become `refused` or `active` through identity or later events", async () => {
    setFlag(proj, false);
    const late = hermes(true);
    const pi = createFakePi({ extensions: [late, kernel()], cwd: proj });
    await pi.start();
    late.registerLate();
    await prompt(pi);
    expect(getSessionState(key(pi))).toBe("disabled");
  });

  it("`refused` never returns to `active` when the package's tools disappear", async () => {
    const tools: { name: string; description: string; parameters: unknown; sourceInfo: { source: string; path: string } }[] = [
      { name: "memory_search", description: "", parameters: {}, sourceInfo: { source: "npm:pi-hermes-memory", path: "/x/y.ts" } },
    ];
    let active = ["read"];
    const stub: KernelPi = {
      getAllTools: () => tools,
      getActiveTools: () => active,
      setActiveTools: (names) => {
        active = names;
      },
      registerTool: () => {},
    };
    const notify = vi.fn();
    const ctx: KernelCtx = { cwd: proj, sessionManager: {}, ui: { notify } };
    const kernelState = createKernelState(stub, { resolveFlag: () => true });

    expect(kernelState.start(ctx)).toBe("refused");
    tools.length = 0; // the package goes away
    expect(kernelState.resolveState(ctx, {})).toBe("refused");
    expect(kernelState.resolveState(ctx, {})).toBe("refused");
    expect(notify).toHaveBeenCalledTimes(1);
  });
});

describe("lazy state without session_start (E3)", () => {
  it("computes nothing before the first event and the state on it", async () => {
    const pi = createFakePi({ extensions: [kernel(true)], cwd: proj });
    await pi.start();
    expect(getSessionState(key(pi))).toBeUndefined();
    await prompt(pi);
    expect(getSessionState(key(pi))).toBe("active");
  });

  it("the lazy path yields `disabled` and `refused` as well", async () => {
    setFlag(proj, false);
    const a = createFakePi({ extensions: [kernel(true)], cwd: proj });
    await a.start();
    await prompt(a);
    expect(getSessionState(key(a))).toBe("disabled");

    rmSync(join(proj, ".pi"), { recursive: true, force: true });
    const b = createFakePi({ extensions: [hermes(), kernel(true)], cwd: proj });
    await b.start();
    await prompt(b);
    expect(getSessionState(key(b))).toBe("refused");
  });

  it("registers the tools on the lazy path when `active` (no session_start ever registers them)", async () => {
    const pi = createFakePi({ extensions: [kernel(true)], cwd: proj });
    await pi.start();
    expect(pi.getAllTools().map((t) => t.name)).not.toContain("context_search"); // nothing before the first event
    await prompt(pi);
    expect(pi.getAllTools().map((t) => t.name)).toEqual(expect.arrayContaining(["context_search", "context_get"]));
    expect(pi.getActiveTools()).toEqual(expect.arrayContaining(["context_search", "context_get"]));
  });

  it("registers no tools on the lazy path for `disabled` and `refused`", async () => {
    setFlag(proj, false);
    const a = createFakePi({ extensions: [kernel(true)], cwd: proj });
    await a.start();
    await prompt(a);
    expect(a.getAllTools().map((t) => t.name)).not.toContain("context_search");

    rmSync(join(proj, ".pi"), { recursive: true, force: true });
    const b = createFakePi({ extensions: [hermes(), kernel(true)], cwd: proj });
    await b.start();
    await prompt(b);
    expect(b.getAllTools().map((t) => t.name)).not.toContain("context_search");
  });
});
