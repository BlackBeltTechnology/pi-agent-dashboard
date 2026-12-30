/**
 * `tool-renderer` claim seams `rowStatus`, `stop` and `stopLabel` in `ToolCallStep`.
 *
 * Covers test-plan #E5 (row status decision table) and #E6 (claim-owned stop,
 * standalone and inside a burst controller), #E3/#E4 of
 * drop-subagent-card-stop-button (a claim-handled stop expands the row).
 * See change: subagent-queue-visibility (design D2).
 * See change: drop-subagent-card-stop-button (design D3).
 */

import { bumpSlotClaimsVersion } from "@blackbelt-technology/dashboard-plugin-runtime";
import { type ClaimEntry, createSlotRegistry, PluginContextProvider } from "@blackbelt-technology/dashboard-plugin-runtime/host";
import { mdiLoading } from "@mdi/js";
import { act, cleanup, fireEvent, render } from "@testing-library/react";
import type React from "react";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { __resetClaimWarningsForTests, ToolCallStep } from "../chat/ToolCallStep.js";
import type { StopController } from "../chat/ToolStopControl.js";
import { ThemeProvider } from "../settings/ThemeProvider.js";
import type { ToolContext } from "../tool-renderers/index.js";

vi.mock("../../hooks/useMobile.js", () => ({
  useMobile: () => false,
  MobileProvider: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));

beforeAll(() => {
  Object.defineProperty(window, "matchMedia", {
    writable: true,
    value: vi.fn().mockImplementation((query: string) => ({
      matches: false,
      media: query,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    })),
  });
});

beforeEach(() => __resetClaimWarningsForTests());
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

type Status = "running" | "complete" | "error" | "elided";

function renderRow(
  claim: Partial<ClaimEntry> | null,
  props: { status: Status; onAbort?: () => void; stopController?: StopController | null },
) {
  const registry = createSlotRegistry();
  if (claim) {
    registry.addClaim({
      pluginId: "p",
      priority: 100,
      slot: "tool-renderer",
      toolName: "Agent",
      Component: () => <div data-testid="plugin-renderer" />,
      ...claim,
    });
  }
  return render(
    <PluginContextProvider registry={registry}>
      <ThemeProvider>
        <ToolCallStep
          toolName="Agent"
          toolCallId="tc-1"
          status={props.status}
          startedAt={Date.now() - 1000}
          toolDetails={{ agentId: "ag-1" }}
          context={{ sessionId: "s-1" } as ToolContext}
          onAbort={props.onAbort}
          stopController={props.stopController}
        />
      </ThemeProvider>
    </PluginContextProvider>,
  );
}

/** The running spinner is the `mdiLoading` glyph. */
const spinner = (c: HTMLElement) => c.querySelector(`path[d="${mdiLoading}"]`);

describe("claim rowStatus decision table (#E5)", () => {
  const variants = {
    queued: () => ({ state: "queued" as const, label: "queued · #2" }),
    stopped: () => ({ state: "stopped" as const, label: "removed from queue" }),
    undefined: () => undefined,
    throws: () => {
      throw new Error("row boom");
    },
  };

  for (const status of ["running", "complete", "error", "elided"] as Status[]) {
    for (const [name, rowStatus] of Object.entries(variants)) {
      it(`status=${status} × rowStatus=${name}`, () => {
        const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
        const { container } = renderRow({ rowStatus }, { status });
        const queued = container.querySelector('[data-testid="tool-row-status-queued"]');
        const stopped = container.querySelector('[data-testid="tool-row-status-stopped"]');
        const label = container.querySelector('[data-testid="tool-row-status-label"]');
        if (name === "queued" && status === "running") {
          expect(queued).not.toBeNull();
          expect(label?.textContent).toBe("queued · #2");
          expect(spinner(container)).toBeNull();
          // The wait time stays visible: queueing starts with the call, so the
          // row's live elapsed counter IS the wait (spec: "with the wait time").
          expect(container.querySelector('[data-testid="tool-row-wait-time"]')?.textContent).toMatch(/^(\d+s|<1s)…$/);
        } else if (name === "stopped" && status === "complete") {
          expect(stopped).not.toBeNull();
          expect(stopped?.className).not.toContain("text-green-400");
          expect(label?.textContent).toBe("removed from queue");
        } else {
          expect(queued).toBeNull();
          expect(stopped).toBeNull();
          expect(label).toBeNull();
        }
        if (name === "throws") {
          expect(warn).toHaveBeenCalledTimes(1);
          expect(String(warn.mock.calls[0][0])).toContain('"p"');
        }
      });
    }
  }

  it("a throwing rowStatus warns ONCE per plugin across renders", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const rowStatus = () => {
      throw new Error("x");
    };
    renderRow({ rowStatus }, { status: "running" });
    cleanup();
    renderRow({ rowStatus }, { status: "running" });
    expect(warn).toHaveBeenCalledTimes(1);
  });

  it("without a claim the row renders as before (spinner + elapsed)", () => {
    const { container } = renderRow(null, { status: "running" });
    expect(container.querySelector('[data-testid="tool-row-status-queued"]')).toBeNull();
    expect(spinner(container)).not.toBeNull(); // the probe can see a spinner
  });
});

describe("claim-owned per-row stop (#E6)", () => {
  const burst = () => ({ state: "idle" as const, stop: vi.fn(), forceKill: vi.fn() });

  for (const [name, stopImpl] of [
    ["true", () => true],
    ["false", () => false],
    [
      "throws",
      () => {
        throw new Error("stop boom");
      },
    ],
    ["absent", undefined],
  ] as const) {
    for (const inBurst of [false, true]) {
      it(`claim.stop=${name}, in burst=${inBurst}`, () => {
        vi.spyOn(console, "warn").mockImplementation(() => {});
        const onAbort = vi.fn();
        const controller = inBurst ? burst() : null;
        const stop = stopImpl ? vi.fn(stopImpl) : undefined;
        const { container } = renderRow(stop ? { stop } : {}, { status: "running", onAbort, stopController: controller });
        const btn = container.querySelector('[data-testid="tool-stop-button"]') as HTMLButtonElement;
        expect(btn).not.toBeNull();
        fireEvent.click(btn);
        if (stop) {
          expect(stop).toHaveBeenCalledWith({ sessionId: "s-1", toolCallId: "tc-1", toolDetails: { agentId: "ag-1" } });
        }
        const existing = inBurst ? controller!.stop : onAbort;
        expect(existing).toHaveBeenCalledTimes(name === "true" ? 0 : 1);
        if (inBurst) expect(onAbort).not.toHaveBeenCalled();
      });
    }
  }

  it("stopLabel supplies the accessible label", () => {
    const { container } = renderRow({ stopLabel: () => "Remove from queue" }, { status: "running", onAbort: vi.fn() });
    const btn = container.querySelector('[data-testid="tool-stop-button"]') as HTMLButtonElement;
    expect(btn.getAttribute("aria-label")).toBe("Remove from queue");
  });
});

describe("a claim-handled stop expands the row (#E3/#E4)", () => {
  /** Collapse the row with header clicks, whatever its initial state. */
  function collapse(container: HTMLElement) {
    const header = container.querySelector('[data-testid="tool-call-step"] button') as HTMLButtonElement;
    if (container.querySelector('[data-testid="plugin-renderer"]')) fireEvent.click(header);
    expect(container.querySelector('[data-testid="plugin-renderer"]')).toBeNull();
  }

  it("#E3 claim stop → true on a collapsed row: row body shown, onAbort not called", () => {
    const onAbort = vi.fn();
    const { container } = renderRow({ stop: () => true }, { status: "running", onAbort });
    collapse(container);
    fireEvent.click(container.querySelector('[data-testid="tool-stop-button"]') as HTMLButtonElement);
    expect(container.querySelector('[data-testid="plugin-renderer"]')).not.toBeNull();
    expect(onAbort).not.toHaveBeenCalled();
  });

  for (const [name, stopImpl] of [
    ["false", () => false],
    [
      "throws",
      () => {
        throw new Error("stop boom");
      },
    ],
  ] as const) {
    it(`#E4 claim stop → ${name}: row stays collapsed, onAbort called once`, () => {
      vi.spyOn(console, "warn").mockImplementation(() => {});
      const onAbort = vi.fn();
      const { container } = renderRow({ stop: stopImpl }, { status: "running", onAbort });
      collapse(container);
      fireEvent.click(container.querySelector('[data-testid="tool-stop-button"]') as HTMLButtonElement);
      expect(container.querySelector('[data-testid="plugin-renderer"]')).toBeNull();
      expect(onAbort).toHaveBeenCalledTimes(1);
    });
  }
});

// ── expandWhenComplete (test-plan F1). See change: add-agent-control-renderer (design D3). ──

describe("claim expandWhenComplete seeds and settles expansion (F1)", () => {
  type Details = Record<string, unknown>;

  function mountRow(claim: Partial<ClaimEntry>, p: { status: Status; details?: Details; images?: React.ComponentProps<typeof ToolCallStep>["images"]; toolCallId?: string; rememberedOpen?: boolean }) {
    const registry = createSlotRegistry();
    registry.addClaim({ pluginId: "p", priority: 100, slot: "tool-renderer", toolName: "AgentControl", Component: () => <div data-testid="plugin-renderer" />, ...claim });
    const tree = (q: { status: Status; details?: Details }) => (
      <PluginContextProvider registry={registry}>
        <ThemeProvider>
          <ToolCallStep toolName="AgentControl" toolCallId={p.toolCallId ?? "tc-1"} status={q.status} images={p.images} rememberedOpen={p.rememberedOpen} toolDetails={q.details} context={{ sessionId: "s-1" } as ToolContext} />
        </ThemeProvider>
      </PluginContextProvider>
    );
    const view = render(tree({ status: p.status, details: p.details }));
    return { view, rerenderWith: (q: { status: Status; details?: Details }) => view.rerender(tree(q)) };
  }
  const open = (c: HTMLElement) => c.querySelector('[data-testid="plugin-renderer"]') !== null;
  const byFlag = (d: Details | undefined) => d?.open === true;

  it("mounting a complete row: predicate true expands, false stays collapsed", () => {
    const claim = { expandWhileRunning: true, expandWhenComplete: byFlag };
    expect(open(mountRow(claim, { status: "complete", details: { open: true } }).view.container)).toBe(true);
    cleanup();
    expect(open(mountRow(claim, { status: "complete", details: { open: false } }).view.container)).toBe(false);
  });

  it("running → complete, untoggled, predicate false: the row collapses", () => {
    const { view, rerenderWith } = mountRow({ expandWhileRunning: true, expandWhenComplete: byFlag }, { status: "running" });
    expect(open(view.container)).toBe(true);
    rerenderWith({ status: "complete", details: { open: false } });
    expect(open(view.container)).toBe(false);
  });

  it("running → complete, untoggled, predicate true: the row stays expanded", () => {
    const { view, rerenderWith } = mountRow({ expandWhileRunning: true, expandWhenComplete: byFlag }, { status: "running" });
    rerenderWith({ status: "complete", details: { open: true } });
    expect(open(view.container)).toBe(true);
  });

  // Change: keep-last-tool-call-open. A remounted row gets the user's earlier choice as `rememberedOpen`.
  it("a remembered toggle is kept across completion after a remount", () => {
    const opened = mountRow({ expandWhenComplete: byFlag }, { status: "running", rememberedOpen: true });
    opened.rerenderWith({ status: "complete", details: { open: false } });
    expect(open(opened.view.container)).toBe(true);
    cleanup();
    const folded = mountRow({ expandWhenComplete: byFlag }, { status: "running", rememberedOpen: false });
    folded.rerenderWith({ status: "complete", details: { open: true } });
    expect(open(folded.view.container)).toBe(false);
  });

  it("a remembered fold wins over the claim's openers after a remount", () => {
    const claim = { expandWhileRunning: true, expandWhenComplete: byFlag };
    const running = mountRow(claim, { status: "running", rememberedOpen: false });
    expect(open(running.view.container)).toBe(false);
    running.rerenderWith({ status: "complete", details: { open: false } });
    expect(open(running.view.container)).toBe(false);
    cleanup();
    expect(open(mountRow(claim, { status: "complete", details: { open: true }, rememberedOpen: false }).view.container)).toBe(false);
  });

  it("a user toggle while running is kept across completion", () => {
    const { view, rerenderWith } = mountRow({ expandWhileRunning: true, expandWhenComplete: byFlag }, { status: "running" });
    fireEvent.click(view.container.querySelector("button")!); // user collapses
    expect(open(view.container)).toBe(false);
    rerenderWith({ status: "complete", details: { open: true } });
    expect(open(view.container)).toBe(false);
  });

  it("a claim without the predicate (Agent) keeps its expansion on completion", () => {
    const { view, rerenderWith } = mountRow({ expandWhileRunning: true }, { status: "running" });
    rerenderWith({ status: "complete", details: { open: false } });
    expect(open(view.container)).toBe(true);
  });

  it("an image row stays expanded even when the predicate is false", () => {
    const images = [{ data: "AAAA", mimeType: "image/png" }];
    const { view } = mountRow({ expandWhenComplete: byFlag }, { status: "complete", details: { open: false }, images });
    expect(open(view.container)).toBe(true);
  });

  it("a healed row (predicate false) expands when the real end clears healedBy", () => {
    const { view, rerenderWith } = mountRow({ expandWhenComplete: (d) => d?.healedBy === undefined && d?.open === true }, { status: "complete", details: { healedBy: "turn_settled" } });
    expect(open(view.container)).toBe(false);
    rerenderWith({ status: "complete", details: { open: true } });
    expect(open(view.container)).toBe(true);
  });

  it("a throwing predicate collapses the row and warns exactly once naming plugin and tool", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const claim = {
      expandWhenComplete: () => {
        throw new Error("boom");
      },
    };
    expect(open(mountRow(claim, { status: "complete", toolCallId: "a" }).view.container)).toBe(false);
    cleanup();
    expect(open(mountRow(claim, { status: "complete", toolCallId: "b" }).view.container)).toBe(false);
    const calls = warn.mock.calls.filter((c) => String(c[0]).includes("expandWhenComplete"));
    expect(calls).toHaveLength(1);
    expect(String(calls[0][0])).toContain("p");
    expect(String(calls[0][0])).toContain("AgentControl");
  });

  it("a non-boolean predicate result counts as false and warns exactly once naming plugin and tool (B1)", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const claim = { expandWhenComplete: (() => "yes") as never };
    expect(open(mountRow(claim, { status: "complete", toolCallId: "a" }).view.container)).toBe(false);
    cleanup();
    expect(open(mountRow(claim, { status: "complete", toolCallId: "b" }).view.container)).toBe(false);
    const calls = warn.mock.calls.filter((c) => String(c[0]).includes("expandWhenComplete"));
    expect(calls).toHaveLength(1);
    expect(String(calls[0][0])).toContain('"p"');
    expect(String(calls[0][0])).toContain("AgentControl");
  });

  it("a claim registered after a complete row mounted applies once; a later user collapse sticks (late claim)", () => {
    const registry = createSlotRegistry();
    const tree = (
      <PluginContextProvider registry={registry}>
        <ThemeProvider>
          <ToolCallStep toolName="AgentControl" toolCallId="tc-late" status="complete" toolDetails={{ open: true }} context={{ sessionId: "s-1" } as ToolContext} />
        </ThemeProvider>
      </PluginContextProvider>
    );
    const view = render(tree);
    expect(open(view.container)).toBe(false);
    act(() => {
      registry.addClaim({ pluginId: "p", priority: 100, slot: "tool-renderer", toolName: "AgentControl", Component: () => <div data-testid="plugin-renderer" />, expandWhenComplete: byFlag });
      bumpSlotClaimsVersion();
    });
    expect(open(view.container)).toBe(true);
    fireEvent.click(view.container.querySelector("button")!);
    expect(open(view.container)).toBe(false);
    act(() => bumpSlotClaimsVersion());
    expect(open(view.container)).toBe(false);
  });
});
