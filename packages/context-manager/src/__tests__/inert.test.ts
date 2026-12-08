// Flag off → the factory registers nothing and the session is indistinguishable
// from one without the package (test-plan #E2).
// See change: context-manager-kernel (task 3.2).
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createKernel } from "../extension.js";
import { bothOrders, createFakePi, type FakeExtension, fromPiFactory } from "./helpers/fake-pi.js";

let home: string;
let project: string;
let prevHome: string | undefined;
let prevEnv: string | undefined;

beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), "cm-inert-home-"));
  project = mkdtempSync(join(tmpdir(), "cm-inert-proj-"));
  prevHome = process.env.HOME;
  prevEnv = process.env.PI_CONTEXT_MANAGER;
  process.env.HOME = home;
  delete process.env.PI_CONTEXT_MANAGER;
});
afterEach(() => {
  if (prevHome === undefined) delete process.env.HOME;
  else process.env.HOME = prevHome;
  if (prevEnv === undefined) delete process.env.PI_CONTEXT_MANAGER;
  else process.env.PI_CONTEXT_MANAGER = prevEnv;
  rmSync(home, { recursive: true, force: true });
  rmSync(project, { recursive: true, force: true });
});

/** A neighbour that touches the prompt, the tool result and registers a tool, like any other extension. */
const neighbour: FakeExtension = {
  name: "neighbour",
  factory: (pi) => {
    const api = pi as unknown as {
      on: (e: string, fn: (ev: Record<string, unknown>) => unknown) => void;
      registerTool: (t: Record<string, unknown>) => void;
    };
    api.registerTool({ name: "neighbour_tool", description: "n", parameters: {} });
    api.on("before_agent_start", (ev) => {
      (ev.systemPromptOptions as { sections: Record<string, string> }).sections.neighbour = "N";
    });
    api.on("tool_result", () => ({ details: { seen: true } }));
  },
};
const kernel = (): FakeExtension => fromPiFactory("kernel", createKernel({ loadCwd: project }));

async function observe(extensions: FakeExtension[]) {
  const pi = createFakePi({ extensions, cwd: project });
  await pi.start();
  const outcome = await pi.beforeAgentStart({ messageType: "user", prompt: "hi" });
  const result = await pi.toolResult({ toolName: "read", toolCallId: "t1", content: [{ type: "text", text: "x" }] });
  return { pi, prompt: outcome.systemPrompt, tools: pi.getActiveTools(), all: pi.getAllTools().map((t) => t.name), result };
}

describe("flag off is inert (E2)", () => {
  it("registers 0 handlers, 0 tools and 0 commands", async () => {
    const { pi } = await observe([kernel()]);
    expect(pi.onCalls.filter((c) => c.ext === "kernel")).toEqual([]);
    expect(pi.handlerCount("session_start")).toBe(0);
    expect(pi.getAllTools().map((t) => t.name)).toEqual(["read", "bash", "edit", "write"]);
    expect(pi.hasCommand("context")).toBe(false);
  });

  it.each(bothOrders("kernel", "neighbour"))("prompt, active tools and a tool result equal a run without the package (%s first)", async (first) => {
    const withKernel = await observe(first === "kernel" ? [kernel(), neighbour] : [neighbour, kernel()]);
    const without = await observe([neighbour]);

    expect(withKernel.prompt).toBe(without.prompt);
    expect(withKernel.tools).toEqual(without.tools);
    expect(withKernel.all).toEqual(without.all);
    expect(withKernel.result).toEqual(without.result);
    expect(withKernel.result?.details).toEqual({ seen: true }); // the comparison is not vacuous
  });

  it("env PI_CONTEXT_MANAGER=0 overrides an enabled global config", async () => {
    mkdirSync(join(home, ".pi", "dashboard"), { recursive: true });
    writeFileSync(join(home, ".pi", "dashboard", "context_manager.json"), JSON.stringify({ enabled: true }));
    process.env.PI_CONTEXT_MANAGER = "0";
    const { pi } = await observe([kernel()]);
    expect(pi.onCalls.filter((c) => c.ext === "kernel")).toEqual([]);
  });
});
