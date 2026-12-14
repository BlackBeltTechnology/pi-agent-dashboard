/** Tool registration + write-hook wiring. See change: add-codegraph-code-plane (tasks 3.1, 3.3, 3.4; test-plan E5, X1). */
import { describe, expect, it, vi } from "vitest";

const driverMock = vi.hoisted(() => ({
  sync: vi.fn(async () => ({ kind: "ok", value: undefined })),
  explore: vi.fn(async () => ({ kind: "ok", value: "SYMBOLS" })),
  options: undefined as { onFailure?: (e: Record<string, unknown>) => void } | undefined,
}));

vi.mock("@blackbelt-technology/pi-dashboard-codegraph-driver", () => ({
  createDriver: (options?: { onFailure?: (e: Record<string, unknown>) => void }) => ({
    ...((driverMock.options = options), {}),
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

  it("every writer failure is logged once with cwd, op, code, exit code and the stderr tail (the extension process owns its own log)", () => {
    const err = vi.spyOn(console, "error").mockImplementation(() => undefined);
    load();
    const onFailure = driverMock.options?.onFailure;
    expect(onFailure).toBeTypeOf("function");
    // `.codegraph/` absent: the driver still reports the failure (it merely skips the record file).
    onFailure?.({ type: "failure", at: "now", cwd: "/no/such/project", op: "sync", code: "exit-nonzero", exitCode: 3, stderr: "a\nb\nc\nd\nboom" });
    expect(err).toHaveBeenCalledTimes(1);
    const line = String(err.mock.calls[0]?.[0]);
    expect(line).toContain("/no/such/project");
    expect(line).toContain("sync");
    expect(line).toContain("exit-nonzero");
    expect(line).toContain("exit 3");
    expect(line).toContain("boom");
    expect(line).not.toContain("a | b");
    err.mockRestore();
  });
});
