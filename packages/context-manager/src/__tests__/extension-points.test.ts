// Kernel extension points for consumers (test-plan #E41, #E42): a tool a consumer hands to the
// kernel follows the K1 lifecycle (registered at `session_start` only when `active`, re-added on
// resume, removed from the active tools on `active` → `refused`), and `/context <name>`
// subcommands are dispatched with the state check, once per name.
// See change: context-manager-blackhole-fork (tasks 2.6, 2.7).
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { KERNEL_TOOL_NAMES, registerSubcommand, registerTool } from "../extension-points.js";
import { contextToolDefinitions } from "../tools.js";
import { kernelExtension, oldPackageExtension, useKernelEnv } from "./helpers/chassis-fixtures.js";
import { createFakePi, type FakeExtension } from "./helpers/fake-pi.js";

const env = useKernelEnv();

const recall = { name: "recall", description: "r", parameters: { type: "object" }, execute: async () => ({ content: [] }) };
const prompt = (fake: ReturnType<typeof createFakePi>) => fake.beforeAgentStart({ messageType: "user", prompt: "hi" });
const warnings = (): string[] => env.warn.mock.calls.map((c) => String(c[0])).filter((m) => m.startsWith("[context-manager]"));

/** Flag on at load (global layer), off for the session cwd: the session is `disabled`. */
const disableSession = (): void => {
  delete process.env.PI_CONTEXT_MANAGER; // restored by `useKernelEnv`
  for (const [dir, enabled] of [[env.home, true], [env.cwd, false]] as const) {
    mkdirSync(join(dir, ".pi", "dashboard"), { recursive: true });
    writeFileSync(join(dir, ".pi", "dashboard", "context_manager.json"), JSON.stringify({ enabled }));
  }
};

/** An old package whose tool appears after `session_start` (the `active` → `refused` edge). */
const lateOldPackage = (): FakeExtension & { appear: () => void } => {
  let api: { registerTool: (t: unknown) => void } | undefined;
  return {
    name: "old-package",
    sourceInfo: { source: "npm:context-mode@1.0.0" },
    factory: (pi) => void (api = pi as never),
    appear: () => api?.registerTool({ name: "ctx_execute", description: "x", parameters: {} }),
  };
};

describe("consumer tools follow the K1 lifecycle (E41)", () => {
  it("`active`: registered and active; resume (/reload) re-adds it", async () => {
    registerTool("blackhole", recall);
    const fake = createFakePi({ cwd: env.cwd, extensions: [kernelExtension(env.loadDir)] });
    await fake.start();
    expect(fake.getAllTools().map((t) => t.name)).toContain("recall");
    expect(fake.getActiveTools()).toContain("recall");
    await fake.reload();
    expect(fake.getActiveTools()).toContain("recall");
  });

  it("`active` → `refused` at the next epoch: the tool is no longer among the active tools", async () => {
    registerTool("blackhole", recall);
    const old = lateOldPackage();
    const fake = createFakePi({ cwd: env.cwd, extensions: [old, kernelExtension(env.loadDir)] });
    await fake.start();
    expect(fake.getActiveTools()).toEqual(expect.arrayContaining(["recall", "context_search", "context_get"]));
    old.appear();
    await prompt(fake);
    expect(fake.getActiveTools()).not.toContain("recall");
    expect(fake.getActiveTools()).not.toContain("context_search");
    expect(fake.getActiveTools()).toContain("ctx_execute");
  });

  it("a same-named tool of another extension is not removed on refusal (identity, not name)", async () => {
    registerTool("blackhole", recall);
    const old = lateOldPackage();
    const other: FakeExtension = {
      name: "other",
      factory: (pi) => (pi as unknown as { on: (e: string, f: () => void) => void }).on("session_start", () => (pi as unknown as { registerTool: (t: unknown) => void }).registerTool({ ...recall, parameters: {} })),
    };
    const fake = createFakePi({ cwd: env.cwd, extensions: [old, kernelExtension(env.loadDir), other] });
    await fake.start(); // `other` re-registers `recall` after the kernel: it now owns the name
    old.appear();
    await prompt(fake);
    expect(fake.getActiveTools()).toContain("recall");
  });

  it("`refused` and `disabled` at the start: never registered, never active", async () => {
    registerTool("blackhole", recall);
    const refused = createFakePi({ cwd: env.cwd, extensions: [oldPackageExtension(), kernelExtension(env.loadDir)] });
    await refused.start();
    expect(refused.getAllTools().map((t) => t.name)).not.toContain("recall");
    expect(refused.getActiveTools()).not.toContain("recall");
    disableSession();
    const disabled = createFakePi({ cwd: env.cwd, extensions: [kernelExtension(env.loadDir)] });
    await disabled.start();
    expect(disabled.getAllTools().map((t) => t.name)).not.toContain("recall");
  });

  it("a second owner registering the same tool name is refused with one warning naming both owners", () => {
    expect(registerTool("blackhole", recall)).toBe(true);
    expect(registerTool("blackhole", recall)).toBe(true); // same owner: replaces (a reload)
    expect(registerTool("intruder", recall)).toBe(false);
    expect(registerTool("intruder", recall)).toBe(false);
    const w = warnings().filter((m) => m.includes("recall"));
    expect(w).toHaveLength(1);
    expect(w[0]).toContain("blackhole");
    expect(w[0]).toContain("intruder");
  });

  it("a consumer tool may not take a kernel tool's name", () => {
    expect(registerTool("blackhole", { ...recall, name: "context_get" })).toBe(false);
    expect(warnings().some((m) => m.includes("context_get") && m.includes("kernel") && m.includes("blackhole"))).toBe(true);
  });
});

describe("/context subcommands (E42)", () => {
  const boot = async (...extra: FakeExtension[]) => {
    const fake = createFakePi({ cwd: env.cwd, extensions: [kernelExtension(env.loadDir), ...extra] });
    await fake.start();
    return fake;
  };

  it("E42: two owners register `export` → the second is refused, one warning names both owners, the first still runs", async () => {
    const x = vi.fn();
    const y = vi.fn();
    expect(registerSubcommand("X", "export", x)).toBe(true);
    expect(registerSubcommand("Y", "export", y)).toBe(false);
    const w = warnings().filter((m) => m.includes("export"));
    expect(w).toHaveLength(1);
    expect(w[0]).toContain("X");
    expect(w[0]).toContain("Y");
    const fake = await boot();
    await fake.runCommand("context", "export now");
    expect(x).toHaveBeenCalledTimes(1);
    expect(y).not.toHaveBeenCalled();
  });

  it("the same owner re-registering a name (a reload) replaces the handler without a warning", () => {
    const a = vi.fn();
    expect(registerSubcommand("X", "export", vi.fn())).toBe(true);
    expect(registerSubcommand("X", "export", a)).toBe(true);
    expect(warnings()).toEqual([]);
  });

  it("a name the dispatcher can never reach (empty, whitespace, upper case) is refused with one warning", () => {
    for (const bad of ["", "memory off", "Memory", "-x"]) expect(registerSubcommand("X", bad, vi.fn())).toBe(false);
    expect(registerSubcommand("X", "Memory", vi.fn())).toBe(false);
    expect(warnings().filter((m) => m.includes('"Memory"'))).toHaveLength(1);
    expect(registerSubcommand("X", "memory-cleanup", vi.fn())).toBe(true);
  });

  it("the reserved kernel tool names are the names `contextToolDefinitions()` registers", () => {
    expect([...KERNEL_TOOL_NAMES].sort()).toEqual(contextToolDefinitions().map((d) => d.name).sort());
  });

  it("`status` belongs to the kernel: a consumer cannot take it", () => {
    expect(registerSubcommand("X", "status", vi.fn())).toBe(false);
    expect(warnings().some((m) => m.includes("status") && m.includes("kernel") && m.includes("X"))).toBe(true);
  });

  it("`active`: `/context <name> <args>` calls the handler with the argument string and the command context", async () => {
    const handler = vi.fn();
    registerSubcommand("blackhole", "memory", handler);
    const fake = await boot();
    await fake.runCommand("context", "memory off now");
    expect(handler).toHaveBeenCalledTimes(1);
    expect(handler.mock.calls[0]?.[0]).toBe("off now");
    expect(handler.mock.calls[0]?.[1]).toBe(fake.ctx);
  });

  it("`refused`: prints the state and does not call the handler", async () => {
    const handler = vi.fn();
    registerSubcommand("blackhole", "memory", handler);
    const fake = await boot(oldPackageExtension());
    await fake.runCommand("context", "memory");
    expect(handler).not.toHaveBeenCalled();
    expect(fake.notifications.map((n) => n.message).join("\n")).toContain("state: refused");
  });

  it("`disabled`: prints the state and does not call the handler", async () => {
    const handler = vi.fn();
    registerSubcommand("blackhole", "memory", handler);
    disableSession();
    const fake = createFakePi({ cwd: env.cwd, extensions: [kernelExtension(env.loadDir)] });
    await fake.start();
    await fake.runCommand("context", "memory");
    expect(handler).not.toHaveBeenCalled();
    expect(fake.notifications.map((n) => n.message).join("\n")).toContain("state: disabled");
  });

  it("an unknown subcommand prints a usage line naming the registered ones", async () => {
    registerSubcommand("blackhole", "memory", vi.fn());
    const fake = await boot();
    await fake.runCommand("context", "nope");
    const text = fake.notifications.map((n) => n.message).join("\n");
    expect(text).toContain("usage: /context");
    expect(text).toContain("status");
    expect(text).toContain("memory");
  });

  it("a throwing handler is reported, not thrown", async () => {
    registerSubcommand("blackhole", "memory", () => { throw new Error("handler boom"); });
    const fake = await boot();
    await expect(fake.runCommand("context", "memory")).resolves.not.toThrow();
    expect(fake.notifications.map((n) => n.message).join("\n")).toContain("handler boom");
  });

  it("`/context status` and bare `/context` still print the status report", async () => {
    const fake = await boot();
    await fake.runCommand("context", "status");
    await fake.runCommand("context", "");
    expect(fake.notifications).toHaveLength(2);
    expect(fake.notifications[0]?.message).toContain("state: active");
  });
});
