// before_agent_start hook wiring (change: inject-dox-doctrine-and-describe,
// test-plan #E18–#E21, #X1, #X2, #P1). Fake pi captures the registered handler;
// temp cwd + isolated HOME give deterministic config resolution.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createFakePi, type FakeExtension, fromPiFactory } from "../../../context-manager/src/__tests__/helpers/fake-pi.js";
import { createKernel } from "../../../context-manager/src/extension.js";
import { REGISTRY_KEY } from "../../../context-manager/src/registry.js";
import { buildMigrationNudge, DOX_DELIMITER } from "../doctrine.js";
import kbExtension from "../extension.js";

type Hook = (event: unknown) => unknown;

/** Load the extension against a fake pi and return its before_agent_start hook. */
function loadHooks(): Hook[] {
  const hooks: Hook[] = [];
  const pi = {
    registerTool: () => {},
    on: (evt: string, fn: Hook) => {
      if (evt === "before_agent_start") hooks.push(fn);
    },
    sendMessage: () => {},
  } as unknown as Parameters<typeof kbExtension>[0];
  kbExtension(pi);
  return hooks;
}

/** One turn: fire the hook on fresh structured options; return what it wrote.
 *  The hook must never return a value (a returned `systemPrompt` would force
 *  pi's prompt and drop later structured contributions). See change:
 *  fix-forced-system-prompt-drops-tool-guidelines. */
function loadHook(): (cwd: string, contextFiles?: unknown) => string | undefined {
  const [hook] = loadHooks();
  return (cwd, contextFiles) => {
    const opts: { cwd: string; contextFiles?: unknown; sections: Record<string, string> } = {
      cwd,
      contextFiles,
      sections: {},
    };
    expect(hook({ systemPrompt: "A", systemPromptOptions: opts })).toBeUndefined();
    return opts.sections.dox_doctrine;
  };
}
const promptOf = (section: string | undefined) => section ?? "";

let home: string;
let cwd: string;
let prevHome: string | undefined;

beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), "kb-hook-home-"));
  cwd = mkdtempSync(join(tmpdir(), "kb-hook-cwd-"));
  prevHome = process.env.HOME;
  process.env.HOME = home;
  delete process.env.KB_DOCTRINE_PATH;
});
afterEach(() => {
  if (prevHome === undefined) delete process.env.HOME;
  else process.env.HOME = prevHome;
  delete process.env.KB_DOCTRINE_PATH;
  rmSync(home, { recursive: true, force: true });
  rmSync(cwd, { recursive: true, force: true });
});

function writeProject(cfg: unknown): void {
  mkdirSync(join(cwd, ".pi", "dashboard"), { recursive: true });
  writeFileSync(join(cwd, ".pi", "dashboard", "knowledge_base.json"), JSON.stringify(cfg));
}
function writeGlobal(cfg: unknown): void {
  mkdirSync(join(home, ".pi", "dashboard"), { recursive: true });
  writeFileSync(join(home, ".pi", "dashboard", "knowledge_base.json"), JSON.stringify(cfg));
}

describe("E18: first-contact nudge fires once per session", () => {
  it("turn 1 has the nudge, turn 2 does not", () => {
    const hook = loadHook();
    const t1 = promptOf(hook(cwd));
    expect(t1).toContain("kb read");
    expect(t1).toContain("kb read + write");
    expect(t1).toContain("off");
    expect(t1).toContain("ask later");
    expect(t1).toContain(".pi/dashboard/knowledge_base.json");
    expect(t1.toLowerCase()).toContain("non-interactive");
    expect(t1).toContain(DOX_DELIMITER); // defaults inject READ

    const t2 = promptOf(hook(cwd));
    expect(t2).not.toContain("which mode to enable");
  });
});

describe("E19: legacy seed → migration nudge, no doctrine fragment", () => {
  it("skips injection and offers migration", () => {
    const hook = loadHook();
    const legacy = [{ path: "AGENTS.md", content: "<!-- dox:write:start -->\nX\n<!-- dox:write:end -->" }];
    const out = promptOf(hook(cwd, legacy));
    expect(out).not.toContain(DOX_DELIMITER);
    expect(out).toContain("legacy copy");
    expect(out).not.toContain("which mode to enable"); // first-contact absent
  });
});

describe("E20: legacy seed + inject off → nothing", () => {
  it("no fragment, no nudges", () => {
    writeProject({ doctrine: { inject: "off" } });
    const hook = loadHook();
    const legacy = [{ content: "<!-- dox:read:manual:start -->\nX" }];
    expect(hook(cwd, legacy)).toBeUndefined();
  });
});

describe("E21: config resolved per turn", () => {
  it("writing doctrine between turns changes the next turn's fragment", () => {
    const hook = loadHook();
    const t1 = promptOf(hook(cwd));
    expect(t1).not.toContain("Documentation Update Protocol (WRITE discipline)");

    writeProject({ doctrine: { inject: "kb", write: true } });
    const t2 = promptOf(hook(cwd));
    expect(t2).toContain("Documentation Update Protocol (WRITE discipline)");
  });
});

describe("X1: malformed project config", () => {
  it("falls back to READ-only defaults, no nudge, warns once", () => {
    mkdirSync(join(cwd, ".pi", "dashboard"), { recursive: true });
    writeFileSync(join(cwd, ".pi", "dashboard", "knowledge_base.json"), '{"doctrine": ');
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      const hook = loadHook();
      for (let i = 0; i < 3; i++) {
        const out = promptOf(hook(cwd));
        expect(out).toContain(DOX_DELIMITER); // READ present
        expect(out).not.toContain("Documentation Update Protocol (WRITE discipline)");
        expect(out).not.toContain("which mode to enable"); // no nudge
      }
      const kbWarns = warn.mock.calls.filter((c) => String(c[0]).startsWith("[kb]"));
      expect(kbWarns).toHaveLength(1);
    } finally {
      warn.mockRestore();
    }
  });
});

describe("X2: unreadable doctrine file", () => {
  it("leaves the prompt unchanged and warns once", () => {
    process.env.KB_DOCTRINE_PATH = join(cwd, "does-not-exist.md");
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      const hook = loadHook();
      expect(hook(cwd)).toBeUndefined(); // no dox_doctrine section
      expect(hook(cwd)).toBeUndefined();
      const kbWarns = warn.mock.calls.filter((c) => String(c[0]).startsWith("[kb]"));
      expect(kbWarns).toHaveLength(1);
    } finally {
      warn.mockRestore();
    }
  });
});

// --- doctrine delivery under the kernel (test-plan #E20, #P4) ---
// See change: context-manager-kernel (tasks 7.7, 7.8).
type KernelState = "active" | "refused" | "disabled" | "absent";
const LEGACY_SEED = [{ path: "AGENTS.md", content: "<!-- dox:write:start -->\nX\n<!-- dox:write:end -->" }];

/** The context manager's kernel loaded (flag on at load) into a fake pi beside the real kb-extension. */
function kernelRig(state: KernelState): FakeExtension[] {
  const kb = fromPiFactory("kb", ((pi: Parameters<typeof kbExtension>[0]) => kbExtension(pi)) as never);
  if (state === "absent") return [kb];
  const loadDir = mkdtempSync(join(tmpdir(), "kb-hook-load-"));
  const kernel = fromPiFactory("kernel", createKernel({ loadCwd: loadDir }));
  // refused: an old context package's tool is registered before the kernel computes its state
  const old: FakeExtension = {
    name: "old",
    sourceInfo: { source: "npm:context-mode@1.0.0" },
    factory: (pi) => (pi as unknown as { registerTool(def: unknown): void }).registerTool({ name: "ctx_search", parameters: {} }),
  };
  return state === "refused" ? [old, kernel, kb] : [kernel, kb];
}

/** Flag layers per state: `active`/`refused` by env; `disabled` = on in the user layer, off in the session's project layer. */
function setFlag(state: KernelState): void {
  delete process.env.PI_CONTEXT_MANAGER;
  if (state === "active" || state === "refused") process.env.PI_CONTEXT_MANAGER = "1";
  if (state === "disabled") {
    mkdirSync(join(home, ".pi", "dashboard"), { recursive: true });
    writeFileSync(join(home, ".pi", "dashboard", "context_manager.json"), JSON.stringify({ enabled: true }));
    mkdirSync(join(cwd, ".pi", "dashboard"), { recursive: true });
    writeFileSync(join(cwd, ".pi", "dashboard", "context_manager.json"), JSON.stringify({ enabled: false }));
  }
}

interface Turn {
  section: string | undefined;
  context: string | undefined;
  messages: { customType?: string; content?: string; display?: boolean }[];
  warns: string[];
}

/** One prompt through the fake pi for a state/seed/readable cell. */
async function oneTurn(state: KernelState, seed: boolean, readable: boolean, extensions = kernelRig(state)): Promise<Turn> {
  setFlag(state);
  if (!readable) process.env.KB_DOCTRINE_PATH = join(cwd, "does-not-exist.md");
  delete (globalThis as Record<symbol, unknown>)[REGISTRY_KEY]; // a fresh registry per cell
  writeProject({ doctrine: { inject: "kb" } });
  const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
  try {
    const fake = createFakePi({ cwd, extensions });
    await fake.start();
    const turn = await fake.beforeAgentStart({ messageType: "user", prompt: "hi" }, seed ? { contextFiles: LEGACY_SEED } : {});
    expect(fake.errors).toEqual([]);
    return {
      section: turn.systemPromptOptions.sections.dox_doctrine,
      context: turn.systemPromptOptions.sections.context,
      messages: turn.messages as Turn["messages"],
      warns: warn.mock.calls.map((c) => String(c[0])).filter((l) => l.startsWith("[kb]")),
    };
  } finally {
    warn.mockRestore();
  }
}

describe("E20: doctrine delivery under the kernel — one injection owner", () => {
  const prevFlag = process.env.PI_CONTEXT_MANAGER;
  afterEach(() => {
    delete (globalThis as Record<symbol, unknown>)[REGISTRY_KEY];
    if (prevFlag === undefined) delete process.env.PI_CONTEXT_MANAGER;
    else process.env.PI_CONTEXT_MANAGER = prevFlag;
  });

  for (const seed of [false, true]) {
    for (const readable of [true, false]) {
      const cell = `seed ${seed ? "present" : "absent"}, doctrine ${readable ? "readable" : "unreadable"}`;

      it(`active, ${cell}`, async () => {
        const t = await oneTurn("active", seed, readable);
        expect(t.section).toBeUndefined(); // kb-extension never writes dox_doctrine while active
        if (seed) {
          expect(t.context).toBeUndefined(); // no pinned doctrine
          expect(t.messages).toHaveLength(1);
          expect(t.messages[0]).toMatchObject({ customType: "context-manager", content: buildMigrationNudge(cwd), display: true });
          expect(t.warns).toEqual([]); // the seeded path never reads the doctrine file
        } else if (readable) {
          expect(t.context?.split(DOX_DELIMITER)).toHaveLength(2); // exactly one fragment, inside the context section
          expect(t.messages).toEqual([]);
          expect(t.warns).toEqual([]);
        } else {
          expect(t.context).toBeUndefined();
          expect(t.messages).toEqual([]); // no doctrine, no nudge
          expect(t.warns).toHaveLength(1); // one [kb] warn
        }
      });

      for (const state of ["refused", "disabled", "absent"] as const) {
        it(`${state}, ${cell}: kb-extension's own section, byte-equal to a no-kernel run`, async () => {
          const t = await oneTurn(state, seed, readable);
          const baseline = await oneTurn("absent", seed, readable);
          expect(t.section).toBe(baseline.section);
          expect(t.context).toBeUndefined();
          expect(t.messages).toEqual([]);
          expect(t.warns).toEqual(baseline.warns);
          if (seed) expect(t.section).toBe(buildMigrationNudge(cwd));
          else if (readable) expect(t.section?.split(DOX_DELIMITER)).toHaveLength(2);
          else expect(t.section).toBeUndefined();
        });
      }
    }
  }

  it("active: kb-extension's own before_agent_start wrote no section, in either load order", async () => {
    setFlag("active");
    writeProject({ doctrine: { inject: "kb" } });
    const [kernel, kb] = kernelRig("active");
    const seen: (string | undefined)[] = [];
    const observer: FakeExtension = {
      name: "observer",
      factory: (pi) =>
        (pi as unknown as { on(e: string, fn: (ev: { systemPromptOptions: { sections: Record<string, string> } }) => void): void }).on("before_agent_start", (ev) => {
          seen.push(ev.systemPromptOptions.sections.dox_doctrine);
        }),
    };
    // kb → observer → kernel: at the observer, only kb has run
    const fake = createFakePi({ cwd, extensions: [kb, observer, kernel] });
    await fake.start();
    const turn = await fake.beforeAgentStart({ messageType: "user", prompt: "hi" });
    expect(seen).toEqual([undefined]);
    expect(turn.systemPromptOptions.sections.context).toContain(DOX_DELIMITER);
  });
});

describe("P4: handler latency under the kernel", () => {
  afterEach(() => {
    delete (globalThis as Record<symbol, unknown>)[REGISTRY_KEY];
    delete process.env.PI_CONTEXT_MANAGER;
  });

  it("kb pinned provider + kernel before_agent_start: p95 over 100 warm turns is < 20 ms", async () => {
    setFlag("active");
    writeGlobal({ doctrine: { inject: "kb" } });
    writeProject({ doctrine: { inject: "kb", write: true } });
    const fake = createFakePi({ cwd, extensions: kernelRig("active") });
    await fake.start();
    // warm up
    for (let i = 0; i < 5; i++) await fake.beforeAgentStart({ messageType: "user", prompt: "hi" });
    const times: number[] = [];
    for (let i = 0; i < 100; i++) {
      const t0 = performance.now();
      const turn = await fake.beforeAgentStart({ messageType: i % 2 ? "custom" : "user", prompt: "hi" });
      times.push(performance.now() - t0);
      expect(turn.systemPromptOptions.sections.context).toContain(DOX_DELIMITER);
    }
    times.sort((a, b) => a - b);
    const p95 = times[Math.ceil(times.length * 0.95) - 1]; // 95th of 100 (index 94)
    expect(p95).toBeLessThan(20);
  });
});

describe("P1: handler latency", () => {
  it("p95 wall time over 100 warm turns is < 20 ms", () => {
    writeGlobal({ doctrine: { inject: "kb" } });
    writeProject({ doctrine: { inject: "kb", write: true } });
    const hook = loadHook();
    // warm up
    for (let i = 0; i < 5; i++) hook(cwd);
    const times: number[] = [];
    for (let i = 0; i < 100; i++) {
      const t0 = performance.now();
      hook(cwd);
      times.push(performance.now() - t0);
    }
    times.sort((a, b) => a - b);
    const p95 = times[Math.ceil(times.length * 0.95) - 1]; // 95th of 100 (index 94)
    expect(p95).toBeLessThan(20);
  });
});

describe("structured section contract", () => {
  it("inject off removes a stale dox_doctrine section and never forces the prompt", () => {
    writeProject({ doctrine: { inject: "off" } });
    const [hook] = loadHooks();
    const opts = { cwd, sections: { dox_doctrine: "stale" } as Record<string, string> };
    expect(hook({ systemPrompt: "A", systemPromptOptions: opts })).toBeUndefined();
    expect(opts.sections.dox_doctrine).toBeUndefined();
  });

  it("missing systemPromptOptions → no-op, no throw", () => {
    const [hook] = loadHooks();
    expect(hook({ systemPrompt: "A" })).toBeUndefined();
    expect(hook(undefined)).toBeUndefined();
  });

  it("reload (two loaded generations firing) yields exactly one doctrine fragment", () => {
    writeProject({ doctrine: { inject: "kb" } });
    const hooks = [...loadHooks(), ...loadHooks()];
    const opts = { cwd, sections: {} as Record<string, string> };
    for (const h of hooks) h({ systemPrompt: "A", systemPromptOptions: opts });
    expect(Object.values(opts.sections).join("\n").split(DOX_DELIMITER)).toHaveLength(2);
  });
});

// test-plan #E21 (kb arm): pi >= 1.2.0 fires before_agent_start for a custom-message
// run (the dashboard Retry turn) with `messageType: "custom"` and NO `prompt`.
// The hook composes on systemPromptOptions only.
// See change: update-pi-core-1-3-adopt-apis (design D2).
describe("E21: a custom-message (Retry) start is tolerated and still gets the doctrine", () => {
  it("does not throw and writes the DOX doctrine section without a prompt", () => {
    const [hook] = loadHooks();
    const opts = { cwd, contextFiles: undefined, sections: {} as Record<string, string> };
    const customEvent = {
      messageType: "custom",
      message: { role: "custom", customType: "pi-dashboard:retry", content: "", display: false },
      systemPrompt: "A",
      systemPromptOptions: opts,
    };
    let out: unknown = "unset";
    expect(() => { out = hook(customEvent); }).not.toThrow();
    expect(out).toBeUndefined();
    expect(opts.sections.dox_doctrine).toContain(DOX_DELIMITER);
  });
});
