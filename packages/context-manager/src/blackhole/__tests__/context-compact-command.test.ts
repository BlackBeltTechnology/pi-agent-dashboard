// Part of the pi-blackhole fork; not upstream code.
/**
 * `/context compact` when pi refuses (design B6, task 4.19; test-plan #E19): the command calls the
 * public `ctx.compact()` and reports pi's own refusal ("Nothing to compact", "Already compacted") as one
 * information line, never as an error. The private eligibility probe is gone.
 *
 * NOTE (group 5): this drives `registerPiVccCommand` through a fake `pi.registerCommand`; when task 5.9
 * moves the command behind the kernel's `/context` subcommand registry, capture the handler from there.
 */
import { describe, expect, it, vi } from "vitest";
import { registerPiVccCommand } from "../commands/pi-vcc.js";
import { Runtime } from "../om/runtime.js";

function rig(refusal: string) {
  let command: { handler: (args: string, ctx: any) => Promise<void> } | undefined;
  const pi = { registerCommand: vi.fn((_name: string, def: any) => void (command = def)), appendEntry: vi.fn(), sendUserMessage: vi.fn() };
  const runtime = new Runtime();
  runtime.configLoaded = true;
  registerPiVccCommand(pi as never, runtime);
  const notify = vi.fn();
  const ctx = {
    cwd: "/tmp/context-compact-command",
    hasUI: true,
    ui: { notify },
    sessionManager: { getSessionId: () => "s1" },
    // pi's `compact()` refuses: the error reaches the command's `onError`
    compact: vi.fn((options: { onError?: (e: Error) => void }) => options.onError?.(new Error(refusal))),
  };
  return { run: () => command!.handler("", ctx), notify, ctx };
}

describe("E19: a branch pi refuses to compact", () => {
  it.each([
    ["Nothing to compact (session too small)"],
    ["Nothing to compact"],
    ["Already compacted"],
  ])("pi's %s is one information line and no error notification", async (refusal) => {
    const r = rig(refusal);
    await r.run();
    expect(r.ctx.compact).toHaveBeenCalledTimes(1);
    expect(r.notify).toHaveBeenCalledTimes(1);
    expect(r.notify.mock.calls[0]?.[1]).toBe("info");
    expect(String(r.notify.mock.calls[0]?.[0]).toLowerCase()).toMatch(/nothing to compact|already compacted/);
    expect(r.notify.mock.calls.some((c) => c[1] === "error")).toBe(false);
  });

  it("control: a genuine failure is still an error", async () => {
    const r = rig("provider exploded");
    await r.run();
    expect(r.notify.mock.calls.filter((c) => c[1] === "error")).toHaveLength(1);
  });
});
