// Part of the pi-blackhole fork; not upstream code.
/**
 * Manual and overflow compaction stay on `session_before_compact` (design B6; E17, E18): pi's own
 * `/compact` and its overflow recovery go through the fork's builder and carry no boundary marker.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { fauxAssistantMessage, type Harness } from "../../__tests__/helpers/agent-session.js";
import { useKernelEnv } from "../../__tests__/helpers/chassis-fixtures.js";
import { REGISTRY_KEY } from "../../registry.js";
import { compactionsOf, eventNames, startFork, textTurn, toolTurn } from "./helpers/load-fork.js";

vi.setConfig({ testTimeout: 60_000 });
const env = useKernelEnv();
const open: Harness[] = [];

afterEach(() => {
  for (const h of open.splice(0)) h.cleanup();
  delete (globalThis as Record<symbol, unknown>)[REGISTRY_KEY];
});

describe("E17: user /compact", () => {
  it("persists a blackhole compaction without the boundary marker; pi emits session_compact", async () => {
    // compactAfterTokens far above the run: no boundary compaction, only the manual one.
    const t = await startFork({ loadCwd: env.loadDir, config: { compactAfterTokens: 1_000_000 }, script: [toolTurn("a"), textTurn("first done"), textTurn("second done")] });
    open.push(t.h);
    await t.h.run("first request");
    await t.h.run("second request");
    expect(compactionsOf(t.probe)).toHaveLength(0);

    await (t.h.session as unknown as { compact: () => Promise<unknown> }).compact(); // what the interactive `/compact` calls
    const compactions = compactionsOf(t.probe);
    expect(compactions).toHaveLength(1);
    expect(compactions[0].details.compactor).toBe("blackhole");
    expect(compactions[0].details["context-manager.boundary"]).toBeUndefined();
    const emitted = t.probe.events.filter((e) => e.name === "session_compact");
    expect(emitted).toHaveLength(1);
    expect(emitted[0]?.event.reason).toBe("manual");
    expect(eventNames(t.probe)).toContain("session_before_compact");
  });
});

describe("E18: context overflow recovery", () => {
  it("pi's overflow compaction carries details.compactor blackhole (and no boundary marker)", async () => {
    const overflow = fauxAssistantMessage([], { stopReason: "error", errorMessage: "prompt is too long: 213462 tokens > 200000 maximum" });
    const t = await startFork({
      loadCwd: env.loadDir,
      config: { compactAfterTokens: 1_000_000 },
      script: [toolTurn("a"), textTurn("first done"), overflow, textTurn("recovered")],
    });
    open.push(t.h);
    await t.h.run("first request");
    await t.h.run("second request"); // the provider reports an overflow once; pi compacts and retries
    await vi.waitFor(() => expect(t.probe.events.some((e) => e.name === "session_compact")).toBe(true));
    await t.h.session.waitForIdle();
    const compactions = compactionsOf(t.probe);
    expect(compactions.length).toBeGreaterThanOrEqual(1);
    expect(compactions[0].details.compactor).toBe("blackhole");
    expect(compactions[0].details["context-manager.boundary"]).toBeUndefined();
    expect(t.probe.events.find((e) => e.name === "session_compact")?.event.reason).toBe("overflow");
  });
});
