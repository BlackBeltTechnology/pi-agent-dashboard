// Self-test of the multi-extension fake-pi runner (task 2.1): it must compose
// handlers like pi 1.8's ExtensionRunner, and reproduce kb-extension's
// first-contact scenario (doctrine-hook.test.ts E18) when driven alone.
// See change: context-manager-kernel.
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { DOX_DELIMITER } from "../../../kb-extension/src/doctrine.js";
import kbExtension from "../../../kb-extension/src/extension.js";
import { bothOrders, createFakePi, type FakeExtension, type FakePiApi, fromPiFactory } from "./helpers/fake-pi.js";

type Pi = FakePiApi & {
  on: (event: string, fn: (e: Record<string, unknown>, ctx: unknown) => unknown) => void;
  registerTool: (def: Record<string, unknown>) => void;
  registerCommand: (name: string, options: { handler: (args: string) => unknown }) => void;
  getAllTools: () => { name: string; sourceInfo: { source: string } }[];
  getActiveTools: () => string[];
};
const ext = (name: string, body: (pi: Pi) => void | Promise<void>, source?: string): FakeExtension => ({
  name,
  factory: (pi) => body(pi as Pi),
  sourceInfo: source ? { source } : undefined,
});

let home: string;
let cwd: string;
let prevHome: string | undefined;
beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), "cm-fakepi-home-"));
  cwd = mkdtempSync(join(tmpdir(), "cm-fakepi-cwd-"));
  prevHome = process.env.HOME;
  process.env.HOME = home;
  delete process.env.KB_DOCTRINE_PATH;
});
afterEach(() => {
  if (prevHome === undefined) delete process.env.HOME;
  else process.env.HOME = prevHome;
  rmSync(home, { recursive: true, force: true });
  rmSync(cwd, { recursive: true, force: true });
});

describe("kb-extension alone through the runner (E18 first-contact)", () => {
  it("turn 1 has the nudge and the doctrine, turn 2 has no nudge", async () => {
    const fake = createFakePi({ cwd, extensions: [fromPiFactory("kb-extension", kbExtension)] });
    await fake.start();
    const t1 = await fake.beforeAgentStart({ messageType: "user", prompt: "hi" });
    const s1 = t1.systemPromptOptions.sections.dox_doctrine ?? "";
    expect(s1).toContain("kb read");
    expect(s1).toContain("kb read + write");
    expect(s1).toContain("ask later");
    expect(s1).toContain(".pi/dashboard/knowledge_base.json");
    expect(s1.toLowerCase()).toContain("non-interactive");
    expect(s1).toContain(DOX_DELIMITER);
    // the handler never forces the prompt
    expect(t1.systemPromptOptions.forceSystemPrompt).toBeUndefined();

    const t2 = await fake.beforeAgentStart({ messageType: "user", prompt: "again" });
    expect(t2.systemPromptOptions.sections.dox_doctrine ?? "").not.toContain("which mode to enable");
    // kb-extension's tools reach getAllTools with the fake sourceInfo
    const kbTools = fake.getAllTools().filter((t) => t.name.startsWith("kb_"));
    expect(kbTools.map((t) => t.name).sort()).toEqual(["kb_get", "kb_guard_pause", "kb_neighbors", "kb_search"]);
    expect(kbTools.every((t) => t.sourceInfo.source === "fake:kb-extension")).toBe(true);
  });

  it("a custom-message start (no prompt) is tolerated and still gets the doctrine", async () => {
    const fake = createFakePi({ cwd, extensions: [fromPiFactory("kb-extension", kbExtension)] });
    await fake.start();
    const r = await fake.beforeAgentStart({
      messageType: "custom",
      message: { role: "custom", customType: "pi-dashboard:retry", content: "", display: false },
    });
    expect(r.systemPromptOptions.sections.dox_doctrine).toContain(DOX_DELIMITER);
    expect(fake.errors).toEqual([]);
  });
});

describe("before_agent_start composition", () => {
  it("handlers see earlier sections in load order, in both orders", async () => {
    const mk = (name: string) =>
      ext(name, (pi) => {
        pi.on("before_agent_start", (e) => {
          const opts = e.systemPromptOptions as { sections: Record<string, string> };
          opts.sections[name] = `seen:${Object.keys(opts.sections).join(",")}`;
        });
      });
    for (const [a, b] of bothOrders(mk("a"), mk("b"))) {
      const fake = createFakePi({ cwd, extensions: [a, b] });
      await fake.start();
      const r = await fake.beforeAgentStart({ messageType: "user", prompt: "p" });
      expect(r.systemPromptOptions.sections[b.name]).toBe(`seen:${a.name}`);
      expect(r.systemPromptOptions.sections[a.name]).toBe("seen:");
    }
  });

  it("a returned systemPrompt becomes forceSystemPrompt and later handlers observe it", async () => {
    let later: { force: unknown; rendered: unknown } | undefined;
    const fake = createFakePi({
      cwd,
      extensions: [
        ext("forcer", (pi) => pi.on("before_agent_start", () => ({ systemPrompt: "FORCED" }))),
        ext("later", (pi) =>
          pi.on("before_agent_start", (e) => {
            later = {
              force: (e.systemPromptOptions as { forceSystemPrompt?: string }).forceSystemPrompt,
              rendered: e.systemPrompt,
            };
          }),
        ),
      ],
    });
    await fake.start();
    const r = await fake.beforeAgentStart({ messageType: "custom" }, { sections: { x: "s" } });
    expect(later).toEqual({ force: "FORCED", rendered: "FORCED" });
    expect(r.systemPrompt).toBe("FORCED");
  });

  it("collects returned messages and records a throwing handler without stopping the chain", async () => {
    const fake = createFakePi({
      cwd,
      extensions: [
        ext("bad", (pi) =>
          pi.on("before_agent_start", () => {
            throw new Error("boom");
          }),
        ),
        ext("msg", (pi) => pi.on("before_agent_start", () => ({ message: { customType: "m" } }))),
      ],
    });
    await fake.start();
    const r = await fake.beforeAgentStart({ messageType: "user", prompt: "p" });
    expect(r.messages).toEqual([{ customType: "m" }]);
    expect(fake.errors).toEqual([{ extension: "bad", event: "before_agent_start", error: "boom" }]);
  });
});

describe("tool_result / tool_call composition (pi replace semantics)", () => {
  const consumer = (name: string, ret: (e: Record<string, unknown>) => unknown) =>
    ext(name, (pi) => pi.on("tool_result", (e) => ret(e)));
  const base = { toolCallId: "t1", toolName: "x", content: [{ type: "text", text: "C" }], structuredContent: { s: 1 } };

  it("chains content and details in load order; a later return wins per field", async () => {
    const fake = createFakePi({
      cwd,
      extensions: [
        consumer("c10", (e) => ({ content: [...(e.content as unknown[]), "l10"], details: "d10" })),
        consumer("c20", (e) => ({ content: [...(e.content as unknown[]), "l20"], details: "d20", structuredContent: { s: 20 } })),
      ],
    });
    await fake.start();
    const r = await fake.toolResult(base);
    expect(r?.content).toEqual([{ type: "text", text: "C" }, "l10", "l20"]);
    expect(r?.details).toBe("d20");
    expect(r?.structuredContent).toEqual({ s: 20 });
  });

  it("content without structuredContent clears it; details-only keeps it; no change → undefined", async () => {
    const run = async (ret: (e: Record<string, unknown>) => unknown) => {
      const fake = createFakePi({ cwd, extensions: [consumer("c", ret)] });
      await fake.start();
      return fake.toolResult(base);
    };
    expect((await run(() => ({ content: ["new"] })))?.structuredContent).toBeUndefined();
    expect((await run(() => ({ details: "d" })))?.structuredContent).toEqual({ s: 1 });
    expect(await run(() => undefined)).toBeUndefined();
  });

  it("passes a nested event (parentToolCallId) through unchanged", async () => {
    const seen: Record<string, unknown>[] = [];
    const fake = createFakePi({
      cwd,
      extensions: [
        ext("rec", (pi) => {
          pi.on("tool_call", (e) => void seen.push(e));
          pi.on("tool_result", (e) => void seen.push(e));
        }),
      ],
    });
    await fake.start();
    const nested = { toolCallId: "p1/1", parentToolCallId: "p1", toolName: "kb_search", input: {} };
    await fake.toolCall(nested);
    await fake.toolResult({ ...nested, content: [] });
    expect(seen.map((e) => [e.type, e.toolCallId, e.parentToolCallId])).toEqual([
      ["tool_call", "p1/1", "p1"],
      ["tool_result", "p1/1", "p1"],
    ]);
  });

  it("tool_call stops at the first block; a throwing tool_call handler propagates", async () => {
    const calls: string[] = [];
    const fake = createFakePi({
      cwd,
      extensions: [
        ext("a", (pi) => pi.on("tool_call", () => void calls.push("a"))),
        ext("blocker", (pi) => pi.on("tool_call", () => (calls.push("blocker"), { block: true, reason: "no" }))),
        ext("never", (pi) => pi.on("tool_call", () => void calls.push("never"))),
      ],
    });
    await fake.start();
    expect(await fake.toolCall({ toolName: "x" })).toEqual({ block: true, reason: "no" });
    expect(calls).toEqual(["a", "blocker"]);

    const thrower = createFakePi({
      cwd,
      extensions: [ext("t", (pi) => pi.on("tool_call", () => { throw new Error("tc"); }))],
    });
    await thrower.start();
    await expect(thrower.toolCall({ toolName: "x" })).rejects.toThrow("tc");
  });
});

describe("tools and lifecycle", () => {
  it("getAllTools carries sourceInfo; registerTool during session_start is visible and active", async () => {
    const fake = createFakePi({
      cwd,
      extensions: [
        ext("pkg", (pi) => pi.on("session_start", () => pi.registerTool({ name: "late_tool" })), "npm:some-pkg@1.0.0"),
        ext("plain", (pi) => pi.registerTool({ name: "early_tool" })),
      ],
    });
    await fake.start();
    const all = fake.getAllTools();
    expect(all.find((t) => t.name === "late_tool")?.sourceInfo.source).toBe("npm:some-pkg@1.0.0");
    expect(all.find((t) => t.name === "early_tool")?.sourceInfo.source).toBe("fake:plain");
    expect(all.find((t) => t.name === "read")?.sourceInfo.source).toBe("builtin");
    expect(fake.getActiveTools()).toEqual(expect.arrayContaining(["read", "late_tool", "early_tool"]));
  });

  it("/reload runs shutdown → factory re-run → session_start with no duplicate handlers", async () => {
    const log: string[] = [];
    const fake = createFakePi({
      cwd,
      extensions: [
        ext("e", (pi) => {
          log.push("factory");
          pi.on("session_start", (ev) => void log.push(`start:${ev.reason}`));
          pi.on("session_shutdown", (ev) => void log.push(`shutdown:${ev.reason}`));
          pi.on("tool_result", () => undefined);
          pi.registerCommand("ping", { handler: () => "pong" });
        }),
      ],
    });
    await fake.start();
    await fake.reload();
    await fake.reload();
    expect(log).toEqual([
      "factory", "start:startup",
      "shutdown:reload", "factory", "start:reload",
      "shutdown:reload", "factory", "start:reload",
    ]);
    expect(fake.handlerCount("tool_result", "e")).toBe(1);
    expect(await fake.runCommand("ping")).toBe("pong");
  });

  it("an API the fake does not model fails loudly", async () => {
    const fake = createFakePi({ cwd, extensions: [ext("x", (pi) => (pi as Record<string, () => void>).nope())] });
    await expect(fake.start()).rejects.toThrow("pi.nope is not modelled");
  });
});
