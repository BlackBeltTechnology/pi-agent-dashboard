// Part of the pi-blackhole fork; not upstream code.
/**
 * Drift detection for the vendored `prepareCompaction` (design B5; E13, task 4.13): on six branch
 * shapes the `preparation` the fork computes (vendored `prepareCompaction` over the session branch,
 * settings from the public `pi.getSettings()`) deep-equals the one pi hands to its real
 * `session_before_compact`. Runs on every pi bump; a failure means re-vendoring `pi-vendor/`.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { type Harness, startHarness } from "../../__tests__/helpers/agent-session.js";
import { getCompactionSettings } from "../pi-vendor/compaction-settings.js";
import { prepareCompaction } from "../pi-vendor/prepare-compaction.js";
import { BIG_OUTPUT, textTurn, toolTurn } from "./helpers/load-fork.js";

vi.setConfig({ testTimeout: 60_000 });
const open: Harness[] = [];
afterEach(() => {
  for (const h of open.splice(0)) h.cleanup();
});

interface Ctl {
  pi?: { getSettings(): unknown };
  sessionManager?: { getBranch(): any[] };
  model?: { provider: string; id: string };
  /** What `session_before_compact` does: `capture` the preparation and cancel, or answer with a fixed summary. */
  mode: "capture" | "summary";
  captured?: any;
  /** Boundary drafts for the shape under test. */
  onTurnEnd?: (event: any) => { entries: unknown[] } | undefined;
}

async function start(script: unknown[], settings: Record<string, unknown>): Promise<{ h: Harness; ctl: Ctl }> {
  const ctl: Ctl = { mode: "capture" };
  // pi's own compaction machinery only: no kernel, no fork.
  const probe = (pi: any): void => {
    ctl.pi = pi;
    pi.on("session_start", (_e: unknown, ctx: any) => {
      ctl.sessionManager = ctx.sessionManager;
      ctl.model = ctx.model;
    });
    pi.on("session_before_compact", (event: any) => {
      if (ctl.mode === "capture") {
        ctl.captured = event.preparation;
        return { cancel: true };
      }
      return { compaction: { summary: "previous summary", firstKeptEntryId: event.preparation.firstKeptEntryId, tokensBefore: event.preparation.tokensBefore } };
    });
    pi.on("turn_end", (event: any) => ctl.onTurnEnd?.(event));
  };
  const h = await startHarness({ extensionFactories: [probe as never], script, persist: true, settings });
  open.push(h);
  return { h, ctl };
}

const compactNow = async (h: Harness): Promise<void> => {
  await (h.session as unknown as { compact: () => Promise<unknown> }).compact().catch(() => undefined); // "Compaction cancelled" in capture mode
};

/** The fork's preparation (vendored) and pi's real one for the session's current branch. */
async function both(h: Harness, ctl: Ctl) {
  const branch = ctl.sessionManager!.getBranch();
  const mine = prepareCompaction(branch, getCompactionSettings(ctl.pi!.getSettings() as never, ctl.model));
  ctl.mode = "capture";
  ctl.captured = undefined;
  await compactNow(h);
  return { mine, pi: ctl.captured };
}

const SMALL_KEEP = { compaction: { keepRecentTokens: 1 } };

describe("E13: vendored prepareCompaction equals pi's preparation", () => {
  it("plain branch", async () => {
    const { h, ctl } = await start([toolTurn("a"), textTurn("first"), textTurn("second")], SMALL_KEEP);
    await h.run("first request");
    await h.run("second request");
    const { mine, pi } = await both(h, ctl);
    expect(pi).toBeDefined();
    expect(mine).toEqual(pi);
    expect(mine?.messagesToSummarize.length).toBeGreaterThan(0);
  });

  it("context edit omitting a tool result", async () => {
    const { h, ctl } = await start([toolTurn("a", BIG_OUTPUT), toolTurn("b"), textTurn("first"), textTurn("second")], SMALL_KEEP);
    let done = false;
    ctl.onTurnEnd = (event) => {
      if (done || event.toolResultEntryIds.length === 0) return undefined;
      done = true;
      return { entries: [...event.entries, { type: "context_edit", targetId: event.toolResultEntryIds[0], replacement: null }] };
    };
    await h.run("first request");
    await h.run("second request");
    const branch = ctl.sessionManager!.getBranch();
    expect(branch.some((e) => e.type === "context_edit")).toBe(true);
    const { mine, pi } = await both(h, ctl);
    expect(pi).toBeDefined();
    expect(mine).toEqual(pi);
    // the omitted result is not part of what gets summarized
    expect(JSON.stringify(mine?.messagesToSummarize)).not.toContain("xxxxxxxxxx");
  });

  it("after a previous compaction", async () => {
    const { h, ctl } = await start([toolTurn("a"), textTurn("first"), toolTurn("b"), textTurn("second"), textTurn("third")], SMALL_KEEP);
    await h.run("first request");
    await h.run("second request");
    ctl.mode = "summary";
    await compactNow(h);
    expect(ctl.sessionManager!.getBranch().some((e) => e.type === "compaction")).toBe(true);
    await h.run("third request");
    const { mine, pi } = await both(h, ctl);
    expect(pi).toBeDefined();
    expect(mine).toEqual(pi);
    expect(mine?.previousSummary).toBe("previous summary");
  });

  it("after a retain-none compaction", async () => {
    const { h, ctl } = await start([toolTurn("a"), textTurn("first"), toolTurn("b"), textTurn("second")], SMALL_KEEP);
    let turn = 0;
    ctl.onTurnEnd = (event) => {
      if (++turn !== 2) return undefined; // the first run's final text turn: compact everything, keep nothing
      return { entries: [...event.entries, { type: "compaction", summary: "retain-none summary", firstKeptEntryId: null }] };
    };
    await h.run("first request");
    await h.run("second request");
    const entry = ctl.sessionManager!.getBranch().find((e) => e.type === "compaction");
    expect(entry?.firstKeptEntryId).toBe(entry?.id); // self-retaining
    const { mine, pi } = await both(h, ctl);
    expect(pi).toBeDefined();
    expect(mine).toEqual(pi);
    expect(mine?.previousSummary).toBe("retain-none summary");
  });

  it("split turn", async () => {
    // One long turn (one user prompt, five tool turns): a keep budget of ~1,500 tokens cuts inside it.
    const { h, ctl } = await start([1, 2, 3, 4, 5].map((n) => toolTurn(`t${n}`, BIG_OUTPUT)).concat(textTurn("done") as never), { compaction: { keepRecentTokens: 1500 } });
    await h.run("one long task");
    const { mine, pi } = await both(h, ctl);
    expect(pi).toBeDefined();
    expect(pi.isSplitTurn).toBe(true); // the shape is real
    expect(mine).toEqual(pi);
    expect(mine?.turnPrefixMessages.length).toBeGreaterThan(0);
  });

  it("a model with a keepRecentTokens override", async () => {
    const { h, ctl } = await start([toolTurn("a"), textTurn("first"), textTurn("second")], {
      compaction: { keepRecentTokens: 100_000, modelOverrides: { "faux/faux-1": { keepRecentTokens: 1 } } },
    });
    await h.run("first request");
    await h.run("second request");
    const { mine, pi } = await both(h, ctl);
    expect(pi).toBeDefined();
    expect(pi.settings.keepRecentTokens).toBe(1); // the override, not the ordinary 100,000
    expect(mine).toEqual(pi);
  });
});
