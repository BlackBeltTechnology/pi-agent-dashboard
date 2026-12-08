// Refusal removes only the kernel's own tools from the active set (review B11): a `context_search` /
// `context_get` another extension registered stays active, at the initial refusal (nothing registered by the
// kernel yet) and at a late refusal after a foreign tool replaced one of the names.
// See change: context-manager-kernel (task 3.3, 4.4).
import { describe, expect, it, vi } from "vitest";
import { createKernelState, type KernelCtx, type KernelPi } from "../state.js";

type Tool = { name: string; parameters: unknown; sourceInfo: { source: string; path: string } };
const OLD: Tool = { name: "memory_search", parameters: {}, sourceInfo: { source: "npm:pi-hermes-memory", path: "/x/y.ts" } };
const foreign = (name: string): Tool => ({ name, parameters: {}, sourceInfo: { source: "npm:some-other-ext", path: "/other/ext.ts" } });

function rig(initial: Tool[], active: string[]) {
  const tools = [...initial];
  let act = active;
  const pi: KernelPi = {
    getAllTools: () => tools,
    getActiveTools: () => act,
    setActiveTools: (names) => {
      act = names;
    },
    registerTool: (def) => {
      const i = tools.findIndex((t) => t.name === def.name);
      const entry: Tool = { name: def.name, parameters: def.parameters, sourceInfo: { source: "kernel", path: "/kernel/index.ts" } };
      if (i >= 0) tools[i] = entry;
      else tools.push(entry);
    },
  };
  const ctx: KernelCtx = { cwd: "/p", sessionManager: {}, ui: { notify: vi.fn() } };
  return { tools, pi, ctx, active: () => act, state: createKernelState(pi, { resolveFlag: () => true }) };
}

describe("B11: refusal deactivates only the kernel's own tools", () => {
  it("initial refusal keeps another extension's active context_search / context_get", () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const r = rig([OLD, foreign("context_search"), foreign("context_get")], ["read", "memory_search", "context_search", "context_get"]);
    expect(r.state.start(r.ctx)).toBe("refused");
    expect(r.active()).toEqual(["read", "memory_search", "context_search", "context_get"]);
    vi.restoreAllMocks();
  });

  it("late refusal removes the kernel's registration but keeps a foreign replacement of the other name", () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const r = rig([], ["read"]);
    expect(r.state.start(r.ctx)).toBe("active");
    expect(r.active()).toEqual(["read", "context_search", "context_get"]);
    r.tools[r.tools.findIndex((t) => t.name === "context_get")] = foreign("context_get"); // a foreign tool takes the name
    r.tools.push(OLD); // the old package shows up
    expect(r.state.resolveState(r.ctx, {})).toBe("refused");
    expect(r.active()).toEqual(["read", "context_get"]); // the kernel's context_search is gone, the foreign context_get stays
    vi.restoreAllMocks();
  });
});
