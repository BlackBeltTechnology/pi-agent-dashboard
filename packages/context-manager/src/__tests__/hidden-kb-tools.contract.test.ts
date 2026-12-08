// The cutover premise (test-plan #E41, K8), on pi's real AgentSession: a test tool whose `prepareLoadout`
// returns `hiddenDeclarations` for all four kb tools. The model's requests then declare none of them (not in the
// system messages' `toolsAdded`, not in the prompt's `<tools>` section, not in its `<rules>` guidelines), the
// persisted system message still declares all four, and the tools stay active and callable: `kb_search` /
// `kb_get` / `kb_neighbors` return what a reference session without the hiding tool returns, the
// `kb_guard_pause` call fires `tool_call`/`tool_result` with `isError:false`, and the guard behaves as in the
// reference (silent in turns 1–2, fires in turn 3). No production code hides anything in this phase.
// Turns are pi's model turns (a pause of 2 covers the turn that sets it and the next one, as in E10/E12): turn 1
// carries the four kb calls (pi runs one message's calls concurrently, so no search rides with the pause),
// turns 2 and 3 each a 3-search chain; pi needs a final text turn after the last tool results.
// Harness: chassis-nested.contract.test.ts (5.5). See change: context-manager-kernel (task 9.9d).
import { Type } from "typebox";
import { afterAll, describe, expect, it } from "vitest";
import kbExtension from "../../../kb-extension/src/extension.js";
import { createKernel } from "../extension.js";
import { REGISTRY_KEY } from "../registry.js";
import { fauxAssistantMessage, fauxToolCall, type Harness, startHarness } from "./helpers/agent-session.js";
import { useKernelEnv } from "./helpers/chassis-fixtures.js";
import { GUARD_TEXT } from "./helpers/kb-rig.js";
import { body } from "./helpers/lessons-rig.js";

const env = useKernelEnv();
const open: Harness[] = [];
afterAll(() => {
  for (const h of open.splice(0)) h.cleanup();
  delete (globalThis as Record<symbol, unknown>)[REGISTRY_KEY];
});

const KB_TOOLS = ["kb_search", "kb_get", "kb_neighbors", "kb_guard_pause"];

/** A tool whose `prepareLoadout` hides the declarations of the four kb tools. */
const hidingTool = (pi: { registerTool: (t: Record<string, unknown>) => void }): void =>
  pi.registerTool({
    name: "loadout_hider",
    label: "Loadout hider",
    description: "Hides the kb tools' declarations from requests.",
    parameters: Type.Object({}),
    prepareLoadout: () => ({ hiddenDeclarations: KB_TOOLS }),
    execute: async () => ({ content: [{ type: "text", text: "ok" }], details: {} }),
  });

interface Event {
  hook: "tool_call" | "tool_result";
  toolName: string;
  isError?: boolean;
}
const recorder =
  (events: Event[]) =>
  (pi: { on: (ev: string, fn: (e: Record<string, unknown>) => void) => void }): void => {
    pi.on("tool_call", (e) => void events.push({ hook: "tool_call", toolName: String(e.toolName) }));
    pi.on("tool_result", (e) => void events.push({ hook: "tool_result", toolName: String(e.toolName), isError: e.isError === true }));
  };

const projectFiles = {
  ".pi/dashboard/knowledge_base.json": JSON.stringify({ sources: [{ kind: "filesystem", ref: "docs", priority: 5 }], dbPath: ".pi/dashboard/kb/index.db" }),
  "docs/a.md": `# Session start\n${body("how a session start loads the context, in the Alpha guide")}\n## Details\n${body("session start details [see b](b.md)")}\n`,
  "docs/b.md": `# Beta\n${body("another doc about the session start")}\n`,
};
const ls = (id: string) => fauxToolCall("bash", { command: "ls" }, { id });
const script = (): unknown[] => [
  fauxAssistantMessage([
    fauxToolCall("kb_search", { query: "session start" }, { id: "s" }),
    fauxToolCall("kb_get", { path: "a.md" }, { id: "g" }),
    fauxToolCall("kb_neighbors", { node: "a.md" }, { id: "n" }),
    fauxToolCall("kb_guard_pause", { turns: 2 }, { id: "p" }),
  ]),
  fauxAssistantMessage([ls("b1"), ls("b2"), ls("b3")]),
  fauxAssistantMessage([ls("c1"), ls("c2"), ls("c3")]),
  fauxAssistantMessage("done"),
];

async function session(hide: boolean, events: Event[]): Promise<Harness> {
  const h = await startHarness({
    extensionFactories: [createKernel({ loadCwd: env.loadDir }), kbExtension as never, recorder(events) as never, ...(hide ? [hidingTool as never] : [])],
    script: script(),
    projectFiles,
  });
  open.push(h);
  await h.run("go");
  return h;
}

const block = (system: string, tag: string): string => system.match(new RegExp(`<${tag}>([\\s\\S]*?)</${tag}>`))?.[1] ?? "";

describe("cutover premise: all four kb tools hidden (E41)", () => {
  // Both sessions run once (in the first test, under its kernel env); each `it` observes one part of the contract.
  let ref: Harness;
  let hid: Harness;
  const hidEvents: Event[] = [];
  const sessions = async (): Promise<void> => {
    if (ref && hid) return;
    ref = await session(false, []);
    hid = await session(true, hidEvents);
  };

  it("the reference declares the four names (the check is not vacuous); the hiding session's requests declare none, in any of the three parts, yet keep them active", async () => {
    await sessions();
    expect(ref.requests.length).toBeGreaterThanOrEqual(4);
    for (const n of KB_TOOLS) expect(ref.requests[0].declared).toContain(n);
    expect(block(ref.requests[0].system, "tools")).toContain("kb_search");
    expect(block(ref.requests[0].system, "rules")).toContain("kb_neighbors");

    expect(hid.requests.length).toBe(ref.requests.length);
    for (const r of hid.requests) {
      for (const n of KB_TOOLS) {
        expect(r.declared).not.toContain(n);
        expect(block(r.system, "tools")).not.toContain(n);
        expect(block(r.system, "rules")).not.toContain(n);
        expect(r.activeTools).toContain(n); // still active
      }
      expect(r.declared).toContain("loadout_hider"); // the hiding is selective
    }
  });

  it("the persisted system message still declares all four", () => {
    const persisted = hid.systemMessages().flatMap((m) => ((m.toolsAdded as { name: string }[] | undefined) ?? []).map((t) => t.name));
    for (const n of KB_TOOLS) expect(persisted).toContain(n);
  });

  it("the tools stay callable with the reference's results; the pause call fires tool_call/tool_result with isError:false", () => {
    const results = (h: Harness, tool: string) => h.toolResults().filter((r) => r.tool === tool);
    for (const tool of ["kb_search", "kb_get", "kb_neighbors"]) {
      expect(results(hid, tool)).toHaveLength(1);
      expect(results(hid, tool)[0].isError).toBe(false);
      expect(results(hid, tool)[0].text).toBe(results(ref, tool)[0].text);
    }
    expect(results(hid, "kb_search")[0].text).toContain("a.md");
    expect(results(hid, "kb_neighbors")[0].text).toContain("b.md");
    expect(results(hid, "kb_guard_pause")[0]).toMatchObject({ isError: false, text: "kb guard suspended for 2 turns." });
    const pause = hidEvents.filter((e) => e.toolName === "kb_guard_pause");
    expect(pause.map((e) => [e.hook, e.isError])).toEqual([
      ["tool_call", undefined],
      ["tool_result", false],
    ]);
  });

  it("the guard is silent in turns 1-2 and fires in turn 3, as in the reference", () => {
    const bash = (h: Harness) => h.toolResults().filter((r) => r.tool === "bash").map((r) => r.text);
    for (const h of [ref, hid]) {
      expect(bash(h)).toHaveLength(6);
      expect(bash(h).slice(0, 3).join("\n")).not.toContain(GUARD_TEXT);
      expect(bash(h).slice(3).join("\n")).toContain(GUARD_TEXT);
    }
  });
});
