// Part of the pi-blackhole fork; not upstream code.
/**
 * Post-compaction work for boundary compactions (design B5; E20, E21): pi emits no
 * `session_compact` for them, so the display-only copy of the dropped output and the success
 * notice run once at the next `turn_start` / `agent_settled`, after the entry is persisted.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { fauxAssistantMessage, fauxToolCall, type Harness } from "../../__tests__/helpers/agent-session.js";
import { useKernelEnv } from "../../__tests__/helpers/chassis-fixtures.js";
import { REGISTRY_KEY } from "../../registry.js";
import { SUCCESS_NOTICE_DELAY_MS } from "../hooks/before-compact.js";
import { BIG_OUTPUT, baselinePlus, branchOf, compactionsOf, startFork, textTurn, toolTurn } from "./helpers/load-fork.js";

vi.setConfig({ testTimeout: 60_000 });
const env = useKernelEnv();
const open: Harness[] = [];

afterEach(() => {
  for (const h of open.splice(0)) h.cleanup();
  delete (globalThis as Record<symbol, unknown>)[REGISTRY_KEY];
});

/** Threshold crossed by the first BIG tool turn (~baseline + 1,000), whatever this environment's empty-session baseline is. */
const D_ONE_BIG = 760;

const COPY = "blackhole-pre-compaction-output";
const copies = (branch: any[]): any[] => branch.filter((e) => e.type === "custom" && e.customType === COPY);

describe("E20: the display-only copy of the dropped assistant text", () => {
  it("is appended once, after the compaction entry, at the next turn_start", async () => {
    // Turn 1: assistant text + a tool call (its text is summarized away); turn 2: a BIG tool turn crosses the threshold at turn_end.
    const explaining = fauxAssistantMessage([{ type: "text", text: "Planning: first I will list the files." }, fauxToolCall("bash", { command: "ls" }, { id: "p1" })], { stopReason: "toolUse" });
    const t = await startFork({
      loadCwd: env.loadDir,
      config: { compactAfterTokens: await baselinePlus(env.loadDir, D_ONE_BIG), midRunCompaction: "resume", showPreCompactionMessage: true },
      script: [explaining, toolTurn("b", BIG_OUTPUT), textTurn("done")],
    });
    open.push(t.h);
    await t.h.run("start the task");

    const branch = branchOf(t.probe);
    const compactions = compactionsOf(t.probe);
    expect(compactions).toHaveLength(1);
    const found = copies(branch);
    expect(found).toHaveLength(1); // exactly one, though turn_start and agent_settled both ran after the compaction
    expect(branch.indexOf(found[0])).toBeGreaterThan(branch.indexOf(compactions[0]));
    expect(found[0].data.compactionEntryId).toBe(compactions[0].id);
    expect(found[0].data.text).toContain("Planning: first I will list the files.");
    // the copy was made at the next turn_start: before the run's last assistant message
    expect(branch.indexOf(found[0])).toBeLessThan(branch.length - 1);
  });

  it("makes no copy when showPreCompactionMessage is off", async () => {
    const explaining = fauxAssistantMessage([{ type: "text", text: "Planning: first I will list the files." }, fauxToolCall("bash", { command: "ls" }, { id: "p1" })], { stopReason: "toolUse" });
    const t = await startFork({
      loadCwd: env.loadDir,
      config: { compactAfterTokens: await baselinePlus(env.loadDir, D_ONE_BIG), midRunCompaction: "resume", showPreCompactionMessage: false },
      script: [explaining, toolTurn("b", BIG_OUTPUT), textTurn("done")],
    });
    open.push(t.h);
    await t.h.run("start the task");
    expect(compactionsOf(t.probe)).toHaveLength(1);
    expect(copies(branchOf(t.probe))).toHaveLength(0);
  });
});

describe("E21: the success notice", () => {
  it("is shown once at agent_settled, compactWasPiVcc is reset, and no session_compact handler duplicates it", async () => {
    const notices: string[] = [];
    const t = await startFork({
      loadCwd: env.loadDir,
      config: { compactAfterTokens: await baselinePlus(env.loadDir, D_ONE_BIG), midRunCompaction: "off" },
      script: [toolTurn("a", BIG_OUTPUT), textTurn("done")],
      notify: (message) => notices.push(message),
    });
    open.push(t.h);
    t.runtime.compactWasPiVcc = true; // a stale flag the post-compaction work must reset
    await t.h.run("start the task");
    expect(compactionsOf(t.probe)).toHaveLength(1);
    expect(t.probe.events.some((e) => e.name === "session_compact")).toBe(false); // nothing for a `session_compact` handler to duplicate

    const success = (): string[] => notices.filter((n) => /source entries processed/.test(n));
    await vi.waitFor(() => expect(success()).toHaveLength(1), { timeout: SUCCESS_NOTICE_DELAY_MS * 10 });
    await new Promise((r) => setTimeout(r, SUCCESS_NOTICE_DELAY_MS + 200)); // and no second one later
    expect(success()).toHaveLength(1);
    expect(t.runtime.compactWasPiVcc).toBe(false);
  });
});
