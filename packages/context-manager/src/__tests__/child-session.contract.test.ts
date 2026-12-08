// An in-process child session (test-plan #E12), on pi's real AgentSession: an
// `active` parent and a child created like `commit-draft-agent` does
// (`createAgentSession` + `SessionManager.inMemory`), the child prompts once and is
// `dispose()`d WITHOUT `session_shutdown`. Then the parent's markdown write reindexes
// once on its own state, its `kb_guard_pause 2` holds 2 turns, its docs search works,
// and the registry holds no id-keyed structure with the child's slot.
// See change: context-manager-kernel (task 6.3).
import { afterEach, describe, expect, it, vi } from "vitest";
import kbExtension from "../../../kb-extension/src/extension.js";
import { createKernel } from "../extension.js";
import { REGISTRY_KEY } from "../registry.js";
import { fauxAssistantMessage, fauxToolCall, type Harness, startHarness } from "./helpers/agent-session.js";
import { useKernelEnv } from "./helpers/chassis-fixtures.js";
import { GUARD_TEXT } from "./helpers/kb-rig.js";

const seen = vi.hoisted(() => ({ reindexes: [] as { state: object; path: string }[] }));
vi.mock("../../../kb-extension/src/reindex.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../../kb-extension/src/reindex.js")>();
  return { ...actual, scheduleReindex: (state: object, _cwd: string, path: string) => void seen.reindexes.push({ state, path }) };
});

const env = useKernelEnv();
const open: Harness[] = [];
afterEach(() => {
  for (const h of open.splice(0)) h.cleanup();
  seen.reindexes.length = 0;
  delete (globalThis as Record<symbol, unknown>)[REGISTRY_KEY];
});

const session = async (script: unknown[], projectFiles: Record<string, string> = {}): Promise<Harness> => {
  const h = await startHarness({ extensionFactories: [createKernel({ loadCwd: env.loadDir }), kbExtension as never], script, projectFiles });
  open.push(h);
  return h;
};
const ls = (id: string) => fauxToolCall("bash", { command: "ls" }, { id });
const lsTurn = (turn: string) => fauxAssistantMessage([ls(`${turn}1`), ls(`${turn}2`), ls(`${turn}3`)]);

describe("in-process child session (E12)", () => {
  it("the parent is unaffected by a child disposed without session_shutdown", async () => {
    const parent = await session(
      [
        // Turn 1 sets the pause (pi runs one message's tool calls concurrently, so no search rides with it).
        fauxAssistantMessage([
          fauxToolCall("write", { path: "docs/p.md", content: "# Parent\n\nalphaquark" }, { id: "pw" }),
          fauxToolCall("kb_guard_pause", { turns: 2 }, { id: "pp" }),
        ]),
        lsTurn("b"),
        lsTurn("c"),
        fauxAssistantMessage([fauxToolCall("kb_search", { query: "alphaquark" }, { id: "ps" })]),
        fauxAssistantMessage("done"),
      ],
      {
        ".pi/dashboard/knowledge_base.json": JSON.stringify({ sources: [{ kind: "filesystem", ref: "docs", priority: 5 }], dbPath: ".pi/dashboard/kb/index.db" }),
        "docs/seed.md": "# Seed Guide\nExplains how the alphaquark seed document is laid out, in enough detail to exceed the merge threshold cleanly and stay a chunk.\n## Layout\nThe alphaquark layout section is intentionally verbose so that it survives merging and remains a distinct chunk for the search.",
      },
    );
    const child = await session(
      [fauxAssistantMessage([fauxToolCall("write", { path: "docs/c.md", content: "# Child" }, { id: "cw" })]), fauxAssistantMessage("child done")],
    );
    await child.run("child prompt");
    const childReindexes = seen.reindexes.splice(0);
    expect(childReindexes.map((r) => r.path)).toEqual(["docs/c.md"]);
    child.dispose(); // no session_shutdown, like commit-draft-agent

    await parent.run("parent prompt");

    // the parent reindexed once, on its own state (not the child's)
    expect(seen.reindexes.map((r) => r.path)).toEqual(["docs/p.md"]);
    expect(seen.reindexes[0].state).not.toBe(childReindexes[0].state);

    // a pause of 2 covers the turn that set it and the next one; the guard fires again in turn 3
    // (as in E10: `kb_guard_pause` for N turns is silent for N turns counting the call turn)
    const results = parent.toolResults();
    expect(results.find((r) => r.tool === "kb_guard_pause")?.text).toBe("kb guard suspended for 2 turns.");
    const bash = results.filter((r) => r.tool === "bash").map((r) => r.text);
    expect(bash).toHaveLength(6);
    expect(bash.slice(0, 3).join("\n")).not.toContain(GUARD_TEXT);
    expect(bash.slice(3).join("\n")).toContain(GUARD_TEXT);

    // the parent's docs search works: its store opened and answered
    const search = results.find((r) => r.tool === "kb_search");
    expect(search?.isError).toBe(false);
    expect(search?.text).toContain("seed.md");

    // the registry keys slots weakly and keeps no id-keyed structure
    const registry = (globalThis as Record<symbol, Record<string, unknown>>)[REGISTRY_KEY];
    expect(registry.slots).toBeInstanceOf(WeakMap);
    for (const value of Object.values(registry)) {
      expect(value instanceof Map || value instanceof Set || Array.isArray(value)).toBe(false);
    }
  });
});
