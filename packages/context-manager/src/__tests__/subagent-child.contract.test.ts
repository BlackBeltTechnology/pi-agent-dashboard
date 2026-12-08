// A real producer child (test-plan #E47, K3): the REAL `pi-dashboard-subagents` 0.9.0 in a real parent
// `AgentSession` with the kernel and kb-extension, and a faux child model that calls `context_search` once and
// replies. The parent calls the producer's `Agent` tool once. The child's loaded extensions register no
// `turn_end` / `agent_end` / `agent_before_settle` / `agent_settled` handler; its kernel is `active`, its model
// request carries the `context` section and its `context_search` returns hits; the agent call ends
// `isError:false`; the parent's guard (a pause of 3 set before the child ran) and docs search are unaffected.
// The kernel and kb-extension reach the child through one discovered extension (the producer's child loads what
// the parent discovers): a shim that hands its `pi` to both factories and records which events they handle.
// Skipped (visibly, with the reason in the title) when the package is absent or older than 0.9.0.
// Harness: packages/agent-teams-plugin/src/__tests__/harness/subagents-live.ts, used as
// packages/agent-teams-plugin/src/bridge/__tests__/inproc-child-guards.test.ts uses it.
// See change: context-manager-kernel (task 9.9h).
import { afterEach, describe, expect, it, vi } from "vitest";
import { detectLiveUpstream, startLiveLead } from "../../../agent-teams-plugin/src/__tests__/harness/subagents-live.js";
import kbExtension from "../../../kb-extension/src/extension.js";
import { createKernel } from "../extension.js";
import { REGISTRY_KEY } from "../registry.js";
import { getSessionState } from "../state.js";
import { useKernelEnv } from "./helpers/chassis-fixtures.js";
import { GUARD_TEXT } from "./helpers/kb-rig.js";
import { body } from "./helpers/lessons-rig.js";

const upstream = await detectLiveUpstream();
const env = useKernelEnv();
const HUB = Symbol.for("cm-test.shim");
const SETTLEMENT = ["turn_end", "agent_end", "agent_before_settle", "agent_settled"];

afterEach(() => {
  delete (globalThis as Record<symbol, unknown>)[REGISTRY_KEY];
  delete (globalThis as Record<symbol, unknown>)[HUB];
});

interface Load {
  events: string[];
  sessionManager?: object;
}

describe.skipIf(!upstream.live)(`E47: a real pi-dashboard-subagents child ${upstream.live ? "" : `(SKIPPED: ${upstream.reason})`}`, () => {
  vi.setConfig({ testTimeout: 60_000 });

  it("the child's kernel is active with the context section and a working context_search; no settlement hook; the parent's guard and docs search are unaffected", async () => {
    const loads: Load[] = [];
    const kernel = createKernel({ loadCwd: env.loadDir });
    (globalThis as Record<symbol, unknown>)[HUB] = {
      load(pi: { on: (ev: string, fn: (e: unknown, c: { sessionManager: object }) => unknown) => unknown }) {
        const rec: Load = { events: [] };
        loads.push(rec);
        const proxy = new Proxy(pi, {
          get(target, prop) {
            if (prop === "on") return (ev: string, fn: never) => (rec.events.push(ev), target.on(ev, fn));
            const v = Reflect.get(target, prop, target);
            return typeof v === "function" ? v.bind(target) : v;
          },
        });
        // a producer child is created without `bindExtensions`: it never fires `session_start`, so any hook names its session
        for (const ev of ["session_start", "before_agent_start", "tool_call"]) pi.on(ev, (_e: unknown, ctx: { sessionManager: object }) => void (rec.sessionManager ??= ctx.sessionManager));
        kernel(proxy as never);
        kbExtension(proxy as never);
      },
    };

    const l = await startLiveLead(upstream, {
      discovered: { "cm-shim": `export default function (pi) { globalThis[Symbol.for("cm-test.shim")].load(pi); }` },
      projectFiles: {
        ".pi/dashboard/knowledge_base.json": JSON.stringify({ sources: [{ kind: "filesystem", ref: "docs", priority: 5 }], dbPath: ".pi/dashboard/kb/index.db" }),
        "docs/a.md": `# Session start\n${body("how a session start loads the context, in the Alpha guide")}\n`,
      },
    });
    try {
      expect(loads).toHaveLength(1); // the parent
      const { piAi } = l;
      const call = (id: string, name: string, args: Record<string, unknown>) => piAi.fauxToolCall(name, args, { id });
      const turn = (...calls: unknown[]) => piAi.fauxAssistantMessage(calls, { stopReason: "toolUse" });
      const ls = (id: string) => call(id, "bash", { command: "ls" });
      const childRequests: { messages: Record<string, any>[] }[] = [];
      l.route({
        lead: [
          turn(call("pz", "kb_guard_pause", { turns: 3 }), call("ps", "kb_search", { query: "session start" })),
          turn(call("ag", "Agent", { subagent_type: "ctx-child", description: "ctx child", prompt: "find the session start doc" })),
          turn(ls("b1"), ls("b2"), ls("b3")),
          turn(ls("c1"), ls("c2"), ls("c3")),
        ],
        child: (context: { messages: Record<string, any>[] }) => {
          childRequests.push(context);
          const answered = context.messages.some((m) => m.role === "toolResult");
          return answered ? piAi.fauxAssistantMessage(piAi.fauxText("child done")) : turn(call("cs", "context_search", { query: "session start" }));
        },
      });
      await l.promptLead("go");

      // the producer ran one child; it loaded the kernel and kb-extension of its own session
      expect(loads).toHaveLength(2);
      const [parent, child] = loads;
      expect(child.sessionManager).toBeDefined();
      expect(child.sessionManager).not.toBe(parent.sessionManager);
      for (const load of loads) for (const hook of SETTLEMENT) expect(load.events, hook).not.toContain(hook);
      expect(child.events).toContain("before_agent_start"); // the loaded extensions really registered their hooks
      expect(getSessionState(child.sessionManager as object)).toBe("active");

      // the child's request carries the context section; its context_search returned hits
      expect(childRequests).toHaveLength(2);
      const system = childRequests[0].messages.find((m) => m.role === "system");
      expect(String(system?.sections?.context ?? "")).not.toBe("");
      const result = childRequests[1].messages.find((m) => m.role === "toolResult" && m.toolName === "context_search");
      expect(result?.isError).toBe(false);
      expect(JSON.stringify(result?.content)).toContain("a.md");

      // the agent call ended without error
      const results = l.leadToolResults();
      expect(results.ag?.isError).toBe(false);

      // the parent: docs search works; the guard's pause of 3 (set before the child ran) was not ticked by the child's turns
      expect(results.ps?.isError).toBe(false);
      expect(results.ps?.text).toContain("a.md");
      const bash = ["b1", "b2", "b3", "c1", "c2", "c3"].map((id) => results[id]?.text ?? "");
      expect(bash.slice(0, 3).join("\n")).not.toContain(GUARD_TEXT);
      expect(bash.slice(3).join("\n")).toContain(GUARD_TEXT);
    } finally {
      await l.dispose();
    }
  });
});
