// Part of the pi-blackhole fork; not upstream code.
/**
 * Continuation contract tests on the installed pi (design B5, B12; E57, E58): a compaction draft
 * after a final assistant-text turn is committed but the turn does not become continuable, and
 * pi reports another handler's `continue: true` where `canContinue` is false while the fork's
 * committed draft stays. The fork never sets `continue`.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { type Harness, startHarness } from "../../__tests__/helpers/agent-session.js";
import { useKernelEnv } from "../../__tests__/helpers/chassis-fixtures.js";
import { REGISTRY_KEY } from "../../registry.js";
import { baselinePlus, compactionsOf, forkConfig, forkRig, textTurn, toolTurn } from "./helpers/load-fork.js";

vi.setConfig({ testTimeout: 60_000 });
const env = useKernelEnv();
const open: Harness[] = [];

afterEach(() => {
  for (const h of open.splice(0)) h.cleanup();
  delete (globalThis as Record<symbol, unknown>)[REGISTRY_KEY];
});

/** ~1,000 tokens of assistant text: on top of the empty-session baseline it crosses `compactAfterTokens` `baseline + D_LONG_TEXT` on its own (the first, tool-only turn stays below). */
const D_LONG_TEXT = 560;
const LONG_TEXT = `final answer ${"lorem ipsum dolor ".repeat(220)}`;

const requestText = (req: { messages: unknown[] }): string => JSON.stringify(req.messages);

describe("E57: a draft after a final assistant-text turn", () => {
  it("is committed at turn_end with no `continue`; the run makes no further request and settles without a second draft", async () => {
    const rig = forkRig({ loadCwd: env.loadDir });
    const h = await startHarness({
      extensionFactories: rig.factories,
      script: [toolTurn("a"), textTurn(LONG_TEXT), textTurn("next answer")],
      persist: true,
      settings: { compaction: { keepRecentTokens: 1 } },
      projectFiles: forkConfig({ memory: false, compaction: "auto", compactAfterTokens: await baselinePlus(env.loadDir, D_LONG_TEXT), midRunCompaction: "resume" }),
    });
    open.push(h);

    await h.run("start the task");
    const turnEnds = rig.probe.boundary.filter((b) => b.hook === "turn_end");
    expect(turnEnds).toHaveLength(2);
    expect(turnEnds[0]?.result).toBeUndefined();
    const draft = turnEnds[1]?.result;
    expect(draft?.entries.some((e: { type: string }) => e.type === "compaction")).toBe(true);
    expect("continue" in (draft ?? {})).toBe(false); // the fork never sets `continue`
    expect(compactionsOf(rig.probe)).toHaveLength(1);
    expect(h.requests).toHaveLength(2); // no third request: the committed draft does not make the turn continuable
    const settle = rig.probe.boundary.find((b) => b.hook === "agent_before_settle");
    expect(settle?.result).toBeUndefined(); // one compaction per run: no settle draft

    await h.run("what next?");
    const next = h.requests[h.requests.length - 1];
    expect(requestText({ messages: next.messages.slice(0, 1) })).toContain("compacted into the following summary");
  });
});

describe("E58: another handler requests continuation where the context cannot continue", () => {
  it("the fork's draft stays committed, pi reports the invalid continuation, the run settles, the fork sets no `continue`", async () => {
    const rig = forkRig({ loadCwd: env.loadDir });
    const errors: { event: string; error: string }[] = [];
    // A second test extension (after the fork) asking to continue at the settle boundary.
    const continuer = (pi: { on: (event: string, handler: () => unknown) => void }): void => {
      pi.on("agent_before_settle", () => ({ continue: true }));
    };
    const h = await startHarness({
      extensionFactories: [...rig.factories, continuer as never],
      script: [toolTurn("a"), textTurn(LONG_TEXT), textTurn("must never be requested")],
      persist: true,
      settings: { compaction: { keepRecentTokens: 1 } },
      projectFiles: forkConfig({ memory: false, compaction: "auto", compactAfterTokens: await baselinePlus(env.loadDir, D_LONG_TEXT), midRunCompaction: "off" }),
      onError: (e) => errors.push({ event: e.event, error: e.error }),
    });
    open.push(h);

    await h.run("start the task");
    expect(compactionsOf(rig.probe)).toHaveLength(1);
    expect(errors.filter((e) => e.error === "agent_before_settle requested continuation without runnable model context")).toHaveLength(1);
    expect(h.requests).toHaveLength(2); // the continuation never ran
    expect(rig.probe.events.some((e) => e.name === "agent_settled")).toBe(true);
    const settle = rig.probe.boundary.find((b) => b.hook === "agent_before_settle");
    expect(settle?.result?.entries.some((e: { type: string }) => e.type === "compaction")).toBe(true);
    expect(settle?.result?.continue).toBeUndefined();
  });
});
