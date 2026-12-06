// Overlap refusal by package identity (test-plan #E6), table style of kb-extension's
// guard.test.ts: identity comes from `sourceInfo`, never from tool names. Plus the
// kernel's own-registration identity, `ownsTool(name)` (task 4.4).
// See change: context-manager-kernel (task 4.1).
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, type MockInstance, vi } from "vitest";
import { createIdentityCache } from "../identity.js";
import { createKernelState, type KernelCtx, type KernelPi, type ToolInfoLike } from "../state.js";

let root: string;
let warn: MockInstance<typeof console.warn>;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "cm-identity-"));
  warn = vi.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(() => {
  vi.restoreAllMocks();
  rmSync(root, { recursive: true, force: true });
});

/** A directory whose package.json `name` is `name`; returns a file path nested inside it. */
const packageDir = (dir: string, name: string): string => {
  mkdirSync(join(root, dir, "dist"), { recursive: true });
  writeFileSync(join(root, dir, "package.json"), JSON.stringify({ name }));
  return join(root, dir, "dist", "index.js");
};

/** Stub of the slice of pi the kernel state uses; `foreignWins` keeps a pre-registered same-name tool. */
const stubPi = (initial: ToolInfoLike[] = [], own = { source: "npm:@scope/kernel", path: "/pkg/kernel/src/extension.ts" }) => {
  const tools = [...initial];
  let active: string[] = ["read"];
  const pi: KernelPi = {
    getAllTools: () => tools,
    getActiveTools: () => active,
    setActiveTools: (names) => {
      active = names;
    },
    registerTool: (def) => {
      if (tools.some((t) => t.name === def.name)) return; // a foreign definition already won
      tools.push({ name: def.name, parameters: def.parameters, sourceInfo: own });
      active = [...active, def.name];
    },
  };
  return { pi, tools, active: () => active };
};

const mkCtx = (): { ctx: KernelCtx; notify: ReturnType<typeof vi.fn> } => {
  const notify = vi.fn();
  return { ctx: { cwd: root, sessionManager: {}, ui: { notify } }, notify };
};

interface Row {
  label: string;
  tool: () => ToolInfoLike;
  refused: boolean;
  pkg?: string;
  source?: string;
}
const rows: Row[] = [
  {
    label: "npm:pi-hermes-memory@0.9.9",
    tool: () => ({ name: "memory_add", sourceInfo: { source: "npm:pi-hermes-memory@0.9.9", path: "/g/node_modules/pi-hermes-memory/x.ts" } }),
    refused: true,
    pkg: "pi-hermes-memory",
    source: "npm:pi-hermes-memory@0.9.9",
  },
  {
    label: "a path into a dir whose package.json name is context-mode",
    tool: () => {
      const path = packageDir("any-dir-name", "context-mode");
      return { name: "ctx_execute", sourceInfo: { source: "local", path } };
    },
    refused: true,
    pkg: "context-mode",
  },
  {
    label: "npm:pi-blackhole (recall)",
    tool: () => ({ name: "recall", sourceInfo: { source: "npm:pi-blackhole", path: "/g/node_modules/pi-blackhole/index.ts" } }),
    refused: true,
    pkg: "pi-blackhole",
    source: "npm:pi-blackhole",
  },
  {
    label: "npm:my-context-mode-ext (look-alike)",
    tool: () => ({ name: "ctx_x", sourceInfo: { source: "npm:my-context-mode-ext", path: join(root, "none", "x.ts") } }),
    refused: false,
  },
  {
    label: "a foreign memory_search",
    tool: () => {
      const path = packageDir("other", "some-other-package");
      return { name: "memory_search", sourceInfo: { source: "npm:some-other-package", path } };
    },
    refused: false,
  },
  {
    label: "a scoped look-alike @scope/pi-blackhole",
    tool: () => ({ name: "t", sourceInfo: { source: "npm:@scope/pi-blackhole@1.0.0", path: join(root, "none", "x.ts") } }),
    refused: false,
  },
  {
    label: "a synthetic builtin source",
    tool: () => ({ name: "read", sourceInfo: { source: "builtin", path: "<builtin:read>" } }),
    refused: false,
  },
];

describe("identity table (E6)", () => {
  describe.each(rows)("$label", (row) => {
    it("at session start", () => {
      const { pi } = stubPi([row.tool()]);
      const { ctx, notify } = mkCtx();
      const state = createKernelState(pi, { resolveFlag: () => true, cache: createIdentityCache() }).start(ctx);

      expect(state).toBe(row.refused ? "refused" : "active");
      if (!row.refused) {
        expect(notify).not.toHaveBeenCalled();
        return;
      }
      expect(notify).toHaveBeenCalledTimes(1);
      const message = String(notify.mock.calls[0]?.[0]);
      expect(message).toContain(row.pkg);
      expect(message).toContain(row.tool().sourceInfo?.source);
      if (row.source) expect(message).toContain(row.source);
      expect(warn).toHaveBeenCalledTimes(1);
      expect(String(warn.mock.calls[0]?.[0])).toMatch(/^\[context-manager\].*refus/i);
    });

    it("registered between prompts, seen at the next epoch", () => {
      const stub = stubPi();
      const { ctx, notify } = mkCtx();
      const kernel = createKernelState(stub.pi, { resolveFlag: () => true, cache: createIdentityCache() });
      expect(kernel.start(ctx)).toBe("active");
      stub.tools.push(row.tool());

      expect(kernel.resolveState(ctx, {})).toBe(row.refused ? "refused" : "active");
      expect(notify).toHaveBeenCalledTimes(row.refused ? 1 : 0);
      if (row.refused) {
        expect(stub.active()).not.toContain("context_search");
        expect(stub.active()).not.toContain("context_get");
      }
    });
  });

  it("one epoch is checked once: the same epoch key does not re-scan", () => {
    const stub = stubPi();
    const { ctx } = mkCtx();
    const kernel = createKernelState(stub.pi, { resolveFlag: () => true, cache: createIdentityCache() });
    kernel.start(ctx);
    const epoch = {};
    kernel.resolveState(ctx, epoch);
    const spy = vi.spyOn(stub.pi, "getAllTools");
    kernel.resolveState(ctx, epoch);
    kernel.resolveState(ctx, epoch);
    expect(spy).not.toHaveBeenCalled();
    kernel.resolveState(ctx, {});
    expect(spy).toHaveBeenCalledTimes(1);
  });

  it("a package.json is read once per path (per-path cache)", () => {
    const path = packageDir("cached", "some-other-package");
    const cache = createIdentityCache();
    const stub = stubPi([{ name: "t", sourceInfo: { source: "local", path } }]);
    const { ctx } = mkCtx();
    const kernel = createKernelState(stub.pi, { resolveFlag: () => true, cache });
    kernel.start(ctx);
    rmSync(join(root, "cached", "package.json")); // a cold re-read would now find nothing; the cache answers
    writeFileSync(join(root, "cached", "package.json"), JSON.stringify({ name: "context-mode" }));
    expect(kernel.resolveState(ctx, {})).toBe("active");
  });
});

describe("ownsTool: the kernel's own registration identity (task 4.4)", () => {
  it("is true for the kernel's tools right after registration, whatever the package is called", () => {
    const stub = stubPi([], { source: "npm:renamed-kernel", path: "/anywhere/else/ext.ts" });
    const { ctx } = mkCtx();
    const kernel = createKernelState(stub.pi, { resolveFlag: () => true, cache: createIdentityCache() });
    kernel.start(ctx);
    expect(kernel.ownsTool(ctx, "context_search")).toBe(true);
    expect(kernel.ownsTool(ctx, "context_get")).toBe(true);
    expect(kernel.ownsTool(ctx, "edit")).toBe(false);
  });

  it("is false once a foreign package replaced the definition (same name, other source)", () => {
    const stub = stubPi();
    const { ctx } = mkCtx();
    const kernel = createKernelState(stub.pi, { resolveFlag: () => true, cache: createIdentityCache() });
    kernel.start(ctx);
    const i = stub.tools.findIndex((t) => t.name === "context_search");
    stub.tools[i] = { name: "context_search", parameters: {}, sourceInfo: { source: "npm:other-pkg", path: "/o/x.ts" } };
    expect(kernel.ownsTool(ctx, "context_search")).toBe(false);
    expect(kernel.ownsTool(ctx, "context_get")).toBe(true);
  });

  it("stays unset (never owns) when a foreign same-name definition already won", () => {
    const foreign: ToolInfoLike = { name: "context_search", parameters: {}, sourceInfo: { source: "npm:other-pkg", path: "/o/x.ts" } };
    const stub = stubPi([foreign]);
    const { ctx } = mkCtx();
    const kernel = createKernelState(stub.pi, { resolveFlag: () => true, cache: createIdentityCache() });
    kernel.start(ctx);
    expect(kernel.ownsTool(ctx, "context_search")).toBe(false);
    expect(kernel.ownsTool(ctx, "context_get")).toBe(true);
  });

  it("is false for a session whose state is not `active`", () => {
    const stub = stubPi();
    const { ctx } = mkCtx();
    const kernel = createKernelState(stub.pi, { resolveFlag: () => false, cache: createIdentityCache() });
    kernel.start(ctx);
    expect(kernel.ownsTool(ctx, "context_search")).toBe(false);
  });
});
