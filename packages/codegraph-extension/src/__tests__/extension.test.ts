/** Tool registration + write-hook wiring. See change: add-codegraph-code-plane (tasks 3.1, 3.3, 3.4; test-plan E5, X1). */
import { describe, expect, it, vi } from "vitest";

const driverMock = vi.hoisted(() => ({
  sync: vi.fn(async () => ({ kind: "ok", value: undefined })),
  explore: vi.fn(async () => ({ kind: "ok", value: "SYMBOLS" })),
}));

vi.mock("@blackbelt-technology/pi-dashboard-codegraph-driver", () => ({
  createDriver: () => ({
    resolve: async () => ({ kind: "ok", binary: {}, rejected: [] }),
    status: async () => ({ kind: "ok", value: { ready: true, initialized: true, pendingTotal: 0, rebuildInProgress: false } }),
    init: async () => ({ kind: "ok", value: undefined }),
    sync: driverMock.sync,
    explore: driverMock.explore,
    writerBusy: () => false,
  }),
}));

import codegraphExtension from "../extension.js";

type Handler = (event: unknown, ctx: unknown) => Promise<unknown> | unknown;
function load() {
  const tools: Array<{ name: string; description: string; promptGuidelines?: string[]; execute: (...a: unknown[]) => Promise<{ content: Array<{ text: string }>; details: Record<string, unknown> }> }> = [];
  const handlers = new Map<string, Handler>();
  const pi = {
    registerTool: (t: (typeof tools)[number]) => tools.push(t),
    on: (name: string, h: Handler) => handlers.set(name, h),
  };
  codegraphExtension(pi as never);
  return { tools, handlers };
}

describe("codegraph extension", () => {
  it("3.1: registers codegraph_explore whose description routes code-structure questions here and docs to kb_search", () => {
    const { tools } = load();
    expect(tools.map((t) => t.name)).toEqual(["codegraph_explore"]);
    expect(tools[0]!.description).toMatch(/who calls|callers/i);
    expect(tools[0]!.description).toMatch(/kb_search/);
  });

  it("3.1: execute passes the driver result through", async () => {
    const { tools } = load();
    const r = await tools[0]!.execute("id", { query: "foo" }, undefined, undefined, { cwd: process.cwd() });
    expect(r.content[0]!.text).toBe("SYMBOLS");
    expect(r.details.kind).toBe("result");
  });

  it("registers its OWN tool_result write-hook and a shutdown hook (kb-extension is untouched)", () => {
    const { handlers } = load();
    expect([...handlers.keys()].sort()).toEqual(["session_shutdown", "tool_result"]);
  });

  it("E5: the hook ignores markdown, errors and non-write tools", async () => {
    vi.useFakeTimers();
    const { handlers } = load();
    driverMock.sync.mockClear();
    const hook = handlers.get("tool_result")!;
    const ctx = { cwd: process.cwd() };
    await hook({ toolName: "write", input: { path: "docs/a.md" } }, ctx);
    await hook({ toolName: "read", input: { path: "src/a.ts" } }, ctx);
    await hook({ toolName: "write", isError: true, input: { path: "src/a.ts" } }, ctx);
    await hook({ toolName: "bash", input: { command: "echo > src/a.ts" } }, ctx);
    await vi.advanceTimersByTimeAsync(5_000);
    expect(driverMock.sync).not.toHaveBeenCalled();
    vi.useRealTimers();
  });
});
