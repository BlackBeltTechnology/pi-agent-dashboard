/**
 * AutomationBoard tests: definition cards (trigger summary, enabled state),
 * per-row actions by validity, recent-runs table + archived filter, and
 * delete-with-confirmation wired to the DELETE route. api mocked.
 *
 * See change: add-automation-plugin, redesign-automation-editor-and-board,
 * use-selector-style-for-automation-selection, inline-automation-editor.
 */

import { encodeFolderPath, HOST_FX_CLASSES } from "@blackbelt-technology/dashboard-plugin-runtime/sdk";
import { withUiPrimitiveProvider } from "@blackbelt-technology/dashboard-plugin-runtime/test-support";
import { Dialog } from "@blackbelt-technology/pi-dashboard-client-utils/Dialog";
import { Popover } from "@blackbelt-technology/pi-dashboard-client-utils/Popover";
import { UI_PRIMITIVE_KEYS } from "@blackbelt-technology/pi-dashboard-shared/dashboard-plugin/ui-primitives.js";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Router } from "wouter";
import { memoryLocation } from "wouter/memory-location";
import type { AutomationConfig, DiscoveredAutomation, RunRecord } from "../shared/automation-types.js";

const nightlyConfig: AutomationConfig = {
  on: { kind: "schedule", cron: "0 9 * * 1" },
  action: { kind: "prompt", prompt: "./prompt.md" },
  model: "@fast",
  mode: "local",
  sandbox: "workspace-write",
  concurrency: "skip",
};

const automations: DiscoveredAutomation[] = [
  { name: "nightly", scope: "folder", dir: "/r/.pi/automation/nightly", valid: true, config: nightlyConfig },
  { name: "broken", scope: "folder", dir: "/r/.pi/automation/broken", valid: false, error: "bad kind" },
];
const runs: RunRecord[] = [
  { runId: "2026-06-19-nightly", name: "nightly", status: "done", dir: "/d1", startedAt: 2, findings: 3 },
  { runId: "2026-06-20-nightly", name: "nightly", status: "done", dir: "/d2", startedAt: 1, archived: true, findings: 0 },
];

const { deleteAutomation } = vi.hoisted(() => ({ deleteAutomation: vi.fn(async () => true) }));

vi.mock("../client/api.js", () => ({
  fetchAutomations: vi.fn(async () => ({ ok: true, automations })),
  listRuns: vi.fn(async (scope: string) => (scope === "folder" ? runs : [])),
  getRunResult: vi.fn(async () => "findings here"),
  createAutomation: vi.fn(async () => ({ ok: true })),
  updateAutomation: vi.fn(async () => ({ ok: true })),
  deleteAutomation,
  runAutomationNow: vi.fn(async () => ({ ok: true })),
  stopAutomationRun: vi.fn(async () => ({ ok: true })),
  getAutomationDefinition: vi.fn(async () => ({ config: nightlyConfig, promptBody: "x" })),
  listTriggerKinds: vi.fn(async () => []),
  isGitCapable: vi.fn(async () => false),
  listActions: vi.fn(async () => []),
}));

import { AutomationBoard } from "../client/AutomationBoard.js";
import { fetchAutomations, getAutomationDefinition, listRuns as listRunsMock, updateAutomation } from "../client/api.js";

// Result / Log render as markdown inside `ui:dialog` (polish-automation-board D7).
function MockMarkdown({ content }: { content: string }) {
  return <div data-testid="mock-markdown">{content}</div>;
}

// The overflow menu renders through the `ui:popover` primitive (body portal).
// Provide the real Popover so its content mounts + dismisses like production;
// menu content lands in document.body, so query it via `screen`, not the
// container-scoped queries returned by render().
function boardTree(props: React.ComponentProps<typeof AutomationBoard>) {
  return withUiPrimitiveProvider(
      {
        [UI_PRIMITIVE_KEYS.popover]: Popover,
        [UI_PRIMITIVE_KEYS.dialog]: Dialog as never,
        [UI_PRIMITIVE_KEYS.markdownContent]: MockMarkdown as never,
        // The editor (opened by Edit / the name) needs these; stubs suffice here.
        [UI_PRIMITIVE_KEYS.modelSelector]: (() => null) as never,
        [UI_PRIMITIVE_KEYS.thinkingLevelSelector]: (() => null) as never,
      },
      <AutomationBoard cwd="/r" {...props} />,
  );
}
function renderBoard(props: React.ComponentProps<typeof AutomationBoard>, hook?: ReturnType<typeof memoryLocation>) {
  const tree = boardTree(props);
  return render(hook ? <Router hook={hook.hook} searchHook={hook.searchHook}>{tree}</Router> : tree);
}

afterEach(cleanup);
beforeEach(() => {
  vi.clearAllMocks();
  // Reset the default impl so a per-test mockImplementation override (Stop
  // test) does not leak into later tests.
  vi.mocked(listRunsMock).mockImplementation(async (scope: string) => (scope === "folder" ? runs : []));
});

const params = { encodedCwd: encodeFolderPath("/r") };

describe("AutomationBoard", () => {
  it("mounts via the shell-overlay route and scopes to the decoded cwd", async () => {
    const { getByTestId } = renderBoard({ params });
    await waitFor(() => expect(getByTestId("automation-board")).toBeTruthy());
    expect(vi.mocked(fetchAutomations)).toHaveBeenCalledWith("/r");
  });

  it("rejects an undecodable encodedCwd instead of running unscoped queries", async () => {
    const { getByTestId } = renderBoard({ params: { encodedCwd: "!!!not-base64!!!" }, cwd: undefined });
    await waitFor(() => expect(getByTestId("automation-board-invalid")).toBeTruthy());
    expect(vi.mocked(fetchAutomations)).not.toHaveBeenCalled();
  });

  it("renders a Back action wired to onBack", async () => {
    const onBack = vi.fn();
    const { getByTestId } = renderBoard({ params, onBack });
    fireEvent.click(getByTestId("automation-board-back"));
    expect(onBack).toHaveBeenCalledTimes(1);
  });

  // test-plan #U1: the board owns its vertical scroll on both branches and
  // keeps Back in a sticky header. See change: fix-automation-board-scroll.
  it("both board branches are bounded vertical scrollers; Back sits in a sticky header", async () => {
    const scrollTokens = ["flex-1", "min-h-0", "overflow-y-auto"];
    const valid = renderBoard({ params, onBack: vi.fn() });
    const root = await waitFor(() => valid.getByTestId("automation-board"));
    for (const tok of scrollTokens) expect(root.classList).toContain(tok);
    const header = valid.getByTestId("automation-board-back").closest(".sticky");
    expect(header).not.toBeNull();
    expect(header?.classList).toContain("top-0");
    cleanup();

    const invalid = renderBoard({ params: { encodedCwd: "!!!not-base64!!!" }, cwd: undefined });
    await waitFor(() => expect(invalid.getByTestId("automation-board-invalid")).toBeTruthy());
    for (const tok of scrollTokens) expect(invalid.getByTestId("automation-board").classList).toContain(tok);
  });

  it("renders definition cards with trigger summary + enabled state", async () => {
    const { getByTestId } = renderBoard({ params });
    await waitFor(() => expect(getByTestId("automation-def-nightly")).toBeTruthy());
    // Humanised schedule; the raw cron stays available on hover (polish-automation-board).
    expect(getByTestId("automation-summary-nightly").textContent).toContain("Mondays at 09:00");
    expect(getByTestId("automation-summary-nightly").getAttribute("title")).toBe("0 9 * * 1");
    expect(getByTestId("automation-enabled-nightly").textContent).toBe("enabled");
  });

  it("shows full actions for valid cards; Edit is a visible card button and only Delete sits under overflow", async () => {
    const { getByTestId, queryByTestId } = renderBoard({ params });
    await waitFor(() => expect(getByTestId("automation-def-nightly")).toBeTruthy());
    // valid → run/toggle/edit direct; only delete under the ⋯ overflow (polish-automation-board E1)
    expect(getByTestId("run-now-nightly")).toBeTruthy();
    expect(getByTestId("toggle-nightly")).toBeTruthy();
    expect(getByTestId("automation-def-nightly").contains(getByTestId("edit-nightly"))).toBe(true);
    fireEvent.click(getByTestId("overflow-nightly"));
    expect(screen.getByTestId("overflow-menu-nightly").querySelector('[data-testid="edit-nightly"]')).toBe(null);
    expect(screen.getByTestId("delete-nightly")).toBeTruthy();
    // invalid → no run/toggle; Edit still visible, Delete under overflow
    expect(queryByTestId("run-now-broken")).toBeNull();
    expect(queryByTestId("toggle-broken")).toBeNull();
    fireEvent.click(getByTestId("overflow-broken"));
    expect(getByTestId("automation-def-broken").contains(getByTestId("edit-broken"))).toBe(true);
    expect(screen.getByTestId("delete-broken")).toBeTruthy();
    expect(getByTestId("automation-error-broken").textContent).toContain("bad kind");
  });

  it("applies session-card visuals: rail, status dot, headless icon, status pill", async () => {
    const { getByTestId } = renderBoard({ params });
    await waitFor(() => expect(getByTestId("automation-def-nightly")).toBeTruthy());
    // enabled (valid, not disabled, not running) → idle status token
    expect(getByTestId("automation-rail-nightly").className).toContain("bg-[var(--status-idle)]");
    expect(getByTestId("automation-dot-nightly").className).toContain("bg-[var(--status-idle)]");
    expect(getByTestId("automation-source-icon-nightly")).toBeTruthy();
    expect(getByTestId("automation-enabled-nightly").textContent).toBe("enabled");
    // invalid → error status token
    expect(getByTestId("automation-rail-broken").className).toContain("bg-[var(--status-error)]");
    expect(getByTestId("automation-enabled-broken").textContent).toBe("invalid");
  });

  it("shows mode meta on the card and the repo crumb in the header", async () => {
    const { getByTestId } = renderBoard({ params });
    await waitFor(() => expect(getByTestId("automation-mode-nightly")).toBeTruthy());
    expect(getByTestId("automation-mode-nightly").textContent).toContain("local");
    expect(getByTestId("automation-repo-crumb").textContent).toBe("r");
  });

  it("renders a per-card last-run summary with findings + result link", async () => {
    const { getByTestId } = renderBoard({ params });
    await waitFor(() => expect(getByTestId("automation-last-run-nightly")).toBeTruthy());
    const text = getByTestId("automation-last-run-nightly").textContent ?? "";
    expect(text).toContain("done");
    expect(text).toContain("3 findings");
    expect(getByTestId("last-run-link-nightly").textContent).toContain("Result");
  });

  it("shows Stop (not Run now) for a running automation and calls /stop", async () => {
    const { stopAutomationRun } = await import("../client/api.js");
    const runningRuns: RunRecord[] = [
      { runId: "2026-06-21-nightly", name: "nightly", status: "running", dir: "/d3", startedAt: 3 },
    ];
    const api = await import("../client/api.js");
    vi.mocked(api.listRuns).mockImplementation(async (scope: string) => (scope === "folder" ? runningRuns : []));
    const { getByTestId, queryByTestId } = renderBoard({ params });
    await waitFor(() => expect(getByTestId("stop-nightly")).toBeTruthy());
    expect(queryByTestId("run-now-nightly")).toBeNull();
    fireEvent.click(getByTestId("stop-nightly"));
    await waitFor(() => expect(stopAutomationRun).toHaveBeenCalledWith("folder", "/r", "2026-06-21-nightly"));
  });

  it("runs table shows findings + status-specific link", async () => {
    const { getByTestId } = renderBoard({ params });
    await waitFor(() => expect(getByTestId("run-findings-2026-06-19-nightly")).toBeTruthy());
    expect(getByTestId("run-findings-2026-06-19-nightly").textContent).toContain("3 findings");
    expect(getByTestId("run-result-2026-06-19-nightly").textContent).toContain("Result");
  });

  it("recent-runs table renders rows with a result link; archived filter preserved", async () => {
    const { getByTestId, queryByTestId } = renderBoard({ params });
    await waitFor(() => expect(getByTestId("automation-run-2026-06-19-nightly")).toBeTruthy());
    expect(getByTestId("run-result-2026-06-19-nightly")).toBeTruthy();
    expect(queryByTestId("automation-run-2026-06-20-nightly")).toBeNull();
    fireEvent.click(getByTestId("automation-show-all"));
    await waitFor(() => expect(getByTestId("automation-run-2026-06-20-nightly")).toBeTruthy());
  });

  it("delete requires confirmation and calls the DELETE route with scope+name", async () => {
    const confirmSpy = vi.spyOn(window, "confirm");
    const { getByTestId } = renderBoard({ params });
    await waitFor(() => expect(getByTestId("overflow-nightly")).toBeTruthy());

    fireEvent.click(getByTestId("overflow-nightly"));
    confirmSpy.mockReturnValueOnce(false);
    fireEvent.click(screen.getByTestId("delete-nightly"));
    expect(deleteAutomation).not.toHaveBeenCalled();

    fireEvent.click(getByTestId("overflow-nightly"));
    confirmSpy.mockReturnValueOnce(true);
    fireEvent.click(screen.getByTestId("delete-nightly"));
    await waitFor(() => expect(deleteAutomation).toHaveBeenCalledWith("folder", "/r", "nightly"));
    confirmSpy.mockRestore();
  });

  it("renders the overflow menu in a body portal (escapes the card's overflow-hidden clip)", async () => {
    const { getByTestId } = renderBoard({ params });
    await waitFor(() => expect(getByTestId("overflow-nightly")).toBeTruthy());
    fireEvent.click(getByTestId("overflow-nightly"));
    // Menu + items land in the popover primitive's body portal, not inside
    // the clipped card <li>.
    const menu = screen.getByTestId("overflow-menu-nightly");
    expect(menu).toBeTruthy();
    expect(document.body.contains(menu)).toBe(true);
    const card = getByTestId("automation-def-nightly");
    expect(card.contains(menu)).toBe(false);
    expect(menu.contains(screen.getByTestId("edit-nightly"))).toBe(false);
    expect(menu.contains(screen.getByTestId("delete-nightly"))).toBe(true);
  });

  it("dismisses the overflow menu on outside click and Esc without invoking Edit/Delete", async () => {
    const { getByTestId } = renderBoard({ params });
    await waitFor(() => expect(getByTestId("overflow-nightly")).toBeTruthy());

    // Outside mousedown closes the menu.
    fireEvent.click(getByTestId("overflow-nightly"));
    expect(screen.getByTestId("overflow-menu-nightly")).toBeTruthy();
    fireEvent.mouseDown(document.body);
    await waitFor(() => expect(screen.queryByTestId("overflow-menu-nightly")).toBeNull());

    // Esc closes the menu.
    fireEvent.click(getByTestId("overflow-nightly"));
    expect(screen.getByTestId("overflow-menu-nightly")).toBeTruthy();
    fireEvent.keyDown(document, { key: "Escape" });
    await waitFor(() => expect(screen.queryByTestId("overflow-menu-nightly")).toBeNull());

    // Neither dismissal fired the destructive action.
    expect(deleteAutomation).not.toHaveBeenCalled();
  });
});

// ── Fan-out: parent occurrence discloses its children ───────────────────────
// See change: add-automation-concurrent-spawn.
describe("AutomationBoard fan-out", () => {
  const parentWithChildren: RunRecord = {
    runId: "2026-07-01-fan",
    name: "nightly",
    status: "done",
    dir: "/p",
    startedAt: 10,
    findings: 7,
    warning: "bounded to 4 concurrent session(s); 6 child(ren) not started",
    children: ["c0", "c1", "c2"],
    childRuns: [
      { runId: "c0", name: "nightly", status: "done", dir: "/p/c0", startedAt: 10, findings: 2, actionLabel: "flows.run:A", parentRunId: "2026-07-01-fan", sessionId: "s0" },
      { runId: "c1", name: "nightly", status: "error", dir: "/p/c1", startedAt: 10, findings: 0, actionLabel: "core.skill:B", parentRunId: "2026-07-01-fan", sessionId: "s1" },
      { runId: "c2", name: "nightly", status: "done", dir: "/p/c2", startedAt: 10, findings: 5, actionLabel: "flows.run:C", parentRunId: "2026-07-01-fan", sessionId: "s2" },
    ],
  };

  beforeEach(() => {
    vi.mocked(listRunsMock).mockImplementation(async (scope: string) =>
      scope === "folder" ? [parentWithChildren] : [],
    );
  });

  it("F1: renders a parent row that expands to its child rows", async () => {
    const { getByTestId, queryByTestId } = renderBoard({ params });
    await waitFor(() => expect(getByTestId("automation-run-2026-07-01-fan")).toBeTruthy());
    // Aggregate findings on the parent.
    expect(getByTestId("run-findings-2026-07-01-fan").textContent).toContain("7");
    // Children hidden until expanded (occurrence is one unit).
    expect(queryByTestId("automation-child-run-c0")).toBeNull();
    fireEvent.click(getByTestId("run-expand-2026-07-01-fan"));
    await waitFor(() => expect(getByTestId("automation-child-run-c0")).toBeTruthy());
    // Each child row shows its own action label + status + findings.
    expect(getByTestId("child-action-c0").textContent).toContain("flows.run:A");
    expect(getByTestId("child-action-c1").textContent).toContain("core.skill:B");
    expect(getByTestId("child-findings-c2").textContent).toContain("5");
    expect(getByTestId("child-result-c1")).toBeTruthy();
  });

  it("F2: surfaces the truncation warning on the parent row", async () => {
    const { getByTestId } = renderBoard({ params });
    await waitFor(() => expect(getByTestId("run-warning-2026-07-01-fan")).toBeTruthy());
    expect(getByTestId("run-warning-2026-07-01-fan").textContent).toContain("6");
  });

  it("F3: a child never renders as an independent top-level run row", async () => {
    const { getByTestId, queryByTestId } = renderBoard({ params });
    await waitFor(() => expect(getByTestId("automation-run-2026-07-01-fan")).toBeTruthy());
    // Children are not top-level run rows (the occurrence is one unit).
    expect(queryByTestId("automation-run-c0")).toBeNull();
    expect(queryByTestId("automation-run-c1")).toBeNull();
  });
});

// ── polish-automation-board: per-automation history, links, orphan Stop ─────
// See change: polish-automation-board (design D7, D8, D10, D11).
describe("AutomationBoard run history + navigation", () => {
  const H = 3_600_000;
  const base = Date.now();
  const run = (runId: string, extra: Partial<RunRecord> = {}): RunRecord => ({
    runId, name: "nightly", status: "done", dir: `/d/${runId}`, startedAt: base - H, endedAt: base - H + 61_000, ...extra,
  });
  const api = async () => await import("../client/api.js");

  // test-plan #E17
  it("E17: same-named folder and global automations keep separate histories", async () => {
    const both: DiscoveredAutomation[] = [
      { name: "x", scope: "folder", dir: "/r/.pi/automation/x", valid: true, config: nightlyConfig },
      { name: "x", scope: "global", dir: "/h/.pi/automation/x", valid: true, config: nightlyConfig },
    ];
    vi.mocked(fetchAutomations).mockResolvedValueOnce({ ok: true, automations: both });
    vi.mocked(listRunsMock).mockImplementation(async (scope: string) =>
      scope === "folder"
        ? [run("f1", { name: "x", scope: "folder" }), run("f2", { name: "x", scope: "folder", startedAt: base - 2 * H })]
        : [run("g1", { name: "x", scope: "global" })],
    );
    const { container } = renderBoard({ params });
    await waitFor(() => expect(container.querySelectorAll('[data-testid^="automation-run-"]').length).toBe(3));
    const cards = container.querySelectorAll('[data-testid="automation-def-x"]');
    expect(cards).toHaveLength(2);
    const ids = (card: Element) => [...card.querySelectorAll('[data-testid^="automation-run-"]')].map((e) => e.getAttribute("data-testid"));
    expect(ids(cards[0]!)).toEqual(["automation-run-f1", "automation-run-f2"]);
    expect(ids(cards[1]!)).toEqual(["automation-run-g1"]);
  });

  // test-plan #E18
  it("E18: latest 3 by default, Show all reveals the rest, archived only with the toggle; chip only above 0", async () => {
    const five = [
      run("r1", { startedAt: base - 1 * H, findings: 0 }),
      run("r2", { startedAt: base - 2 * H, findings: 2 }),
      run("r3", { startedAt: base - 3 * H, findings: 0 }),
      run("r4", { startedAt: base - 4 * H, findings: 0 }),
      run("r5", { startedAt: base - 5 * H, findings: 0, archived: true }),
    ];
    vi.mocked(listRunsMock).mockImplementation(async (scope: string) => (scope === "folder" ? five : []));
    const { getByTestId, queryByTestId, container } = renderBoard({ params });
    const rows = () => container.querySelectorAll('[data-testid^="automation-run-"]').length;
    await waitFor(() => expect(rows()).toBe(3));
    expect(getByTestId("run-findings-r2").textContent).toBe("2 findings");
    expect(container.textContent).not.toContain("0 findings");
    expect(getByTestId("run-history-all-nightly").textContent).toBe("Show all (4)");
    fireEvent.click(getByTestId("run-history-all-nightly"));
    expect(rows()).toBe(4);
    expect(queryByTestId("automation-run-r5")).toBe(null);
    fireEvent.click(getByTestId("automation-show-all"));
    expect(getByTestId("automation-run-r5").textContent).toContain("archived");
  });

  // test-plan #E19
  it("E19: secondary link by status — Monitor, Monitor, Result, Result, Log; a parent expands instead", async () => {
    const rowsIn = [
      run("running", { status: "running", sessionId: "s-a", tracked: true, endedAt: undefined, startedAt: base - 1 * H }),
      run("orphan", { status: "running", sessionId: "s-b", orphaned: true, endedAt: undefined, startedAt: base - 2 * H }),
      run("done", { sessionId: "s-c", startedAt: base - 3 * H }),
      run("stopped", { status: "stopped", sessionId: "s-d", startedAt: base - 4 * H, error: "stopped by user" }),
      run("error", { status: "error", sessionId: "s-e", startedAt: base - 5 * H, error: "boom" }),
      run("parent", { startedAt: base - 6 * H, children: ["k"], childRuns: [run("k", { parentRunId: "parent", sessionId: "s-k" })] }),
    ];
    vi.mocked(listRunsMock).mockImplementation(async (scope: string) => (scope === "folder" ? rowsIn : []));
    const { getByTestId, queryByTestId } = renderBoard({ params });
    await waitFor(() => expect(getByTestId("run-history-all-nightly")).toBeTruthy());
    fireEvent.click(getByTestId("run-history-all-nightly"));
    const link = (id: string) => getByTestId(`run-result-${id}`).textContent;
    expect([link("running"), link("orphan"), link("done"), link("stopped"), link("error")]).toEqual([
      "Monitor", "Monitor", "Result", "Result", "Log",
    ]);
    expect(queryByTestId("run-result-parent")).toBe(null);
    expect(getByTestId("run-expand-parent").getAttribute("aria-expanded")).toBe("false");
    expect(getByTestId("run-label-done").getAttribute("title")).toBe("done");
    expect(getByTestId("run-label-done").textContent).not.toContain("done");
  });

  it("Open session navigates to the live view only for a tracked running run, else the archived view; Monitor opens the run route", async () => {
    const rowsIn = [
      run("live", { status: "running", sessionId: "s-live", tracked: true, endedAt: undefined, startedAt: base - 1 * H }),
      run("old", { sessionId: "s-old", startedAt: base - 2 * H }),
    ];
    vi.mocked(listRunsMock).mockImplementation(async (scope: string) => (scope === "folder" ? rowsIn : []));
    const { getByTestId } = renderBoard({ params });
    await waitFor(() => expect(getByTestId("run-session-old")).toBeTruthy());
    fireEvent.click(getByTestId("run-session-old"));
    expect(`${window.location.pathname}${window.location.search}`).toBe("/session/s-old?archived=1");
    fireEvent.click(getByTestId("run-session-live"));
    expect(`${window.location.pathname}${window.location.search}`).toBe("/session/s-live");
    fireEvent.click(getByTestId("run-result-live"));
    expect(window.location.pathname).toBe(`/folder/${encodeFolderPath("/r")}/automations/run/s-live`);
  });

  // task 5.10 — markdown in the ui:dialog primitive, never a raw <pre> panel.
  it("Result opens the run's result.md as markdown inside a dialog", async () => {
    const { getByTestId } = renderBoard({ params });
    await waitFor(() => expect(getByTestId("run-result-2026-06-19-nightly")).toBeTruthy());
    fireEvent.click(getByTestId("run-result-2026-06-19-nightly"));
    await waitFor(() => expect(screen.getByTestId("mock-markdown").textContent).toBe("findings here"));
    const panel = screen.getByTestId("run-result-panel");
    expect(panel.closest('[role="dialog"]') ?? panel.querySelector('[role="dialog"]') ?? (panel.getAttribute("role") === "dialog" ? panel : null)).not.toBe(null);
    expect(document.querySelector("pre")).toBe(null);
  });

  // test-plan #E20
  it("E20: Edit is visible without the overflow; the name opens the editor; overflow holds only Delete", async () => {
    const { getByTestId } = renderBoard({ params });
    await waitFor(() => expect(getByTestId("edit-nightly").textContent).toBe("Edit"));
    fireEvent.click(getByTestId("automation-name-nightly"));
    await waitFor(() =>
      expect(getByTestId("automation-def-nightly").contains(getByTestId("automation-editor-folder:nightly"))).toBe(true),
    );
    fireEvent.click(getByTestId("overflow-nightly"));
    const items = screen.getByTestId("overflow-menu-nightly").querySelectorAll("button");
    expect([...items].map((b) => b.getAttribute("data-testid"))).toEqual(["delete-nightly"]);
  });

  it("closing the editor returns focus to the control that opened it", async () => {
    const { getByTestId } = renderBoard({ params });
    await waitFor(() => expect(getByTestId("edit-nightly")).toBeTruthy());
    const edit = getByTestId("edit-nightly");
    fireEvent.click(edit);
    await waitFor(() => expect(getByTestId("editor-cancel")).toBeTruthy());
    await waitFor(() => expect(screen.queryByTestId("editor-loading")).toBe(null));
    fireEvent.click(getByTestId("editor-cancel"));
    await waitFor(() => expect(screen.queryByTestId("automation-editor-folder:nightly")).toBe(null));
    expect(document.activeElement).toBe(edit);
  });

  // test-plan #E22
  it("E22: an empty folder explains automations and offers + Create Automation", async () => {
    vi.mocked(fetchAutomations).mockResolvedValueOnce({ ok: true, automations: [] });
    const { getByTestId } = renderBoard({ params });
    await waitFor(() => expect(getByTestId("automation-empty")).toBeTruthy());
    expect(getByTestId("automation-empty").textContent).toContain("runs a prompt, skill or flow");
    expect(getByTestId("automation-empty-create").textContent).toBe("+ Create Automation");
  });

  // test-plan #F7
  it("F7: the running stripe sits on the rail and the running pill, not the card root", async () => {
    vi.mocked(listRunsMock).mockImplementation(async (scope: string) =>
      scope === "folder" ? [run("live", { status: "running", tracked: true, endedAt: undefined })] : [],
    );
    const { getByTestId } = renderBoard({ params });
    await waitFor(() => expect(getByTestId("stop-nightly")).toBeTruthy());
    const card = getByTestId("automation-def-nightly");
    expect(getByTestId("automation-rail-nightly").contains(getByTestId("automation-rail-stripe-nightly"))).toBe(true);
    expect(getByTestId("automation-enabled-nightly").contains(getByTestId("automation-pill-stripe-nightly"))).toBe(true);
    const stripeParents = [...card.querySelectorAll(".card-stripes-fx")].map((el) => el.parentElement);
    expect(stripeParents.includes(card)).toBe(false);
    expect(card.className).not.toContain("card-stripes");
  });
});

describe("AutomationBoard orphaned run + honest Stop", () => {
  const orphan: RunRecord = {
    runId: "orph", name: "nightly", status: "running", dir: "/d/orph", startedAt: Date.now() - 600_000,
    sessionId: "s-orph", orphaned: true, tracked: false, sessionConnected: true, scope: "folder",
  };
  const stopped: RunRecord = { ...orphan, status: "stopped", orphaned: false, endedAt: Date.now(), error: "stopped by user" };

  beforeEach(() => {
    vi.mocked(listRunsMock).mockImplementation(async (scope: string) => (scope === "folder" ? [orphan] : []));
  });

  it("shows the orphaned pill and a notice naming connectivity, with a session link", async () => {
    const { getByTestId } = renderBoard({ params });
    await waitFor(() => expect(getByTestId("automation-orphan-notice-nightly")).toBeTruthy());
    expect(getByTestId("automation-enabled-nightly").textContent).toBe("orphaned");
    expect(getByTestId("automation-orphan-notice-nightly").textContent).toContain("still connected");
    expect(getByTestId("orphan-session-nightly").textContent).toContain("Open session");
  });

  // test-plan #F3
  it("F3: Stop opens a confirm; Esc dismisses it without stopping", async () => {
    const { stopAutomationRun } = await import("../client/api.js");
    const { getByTestId } = renderBoard({ params });
    await waitFor(() => expect(getByTestId("stop-nightly")).toBeTruthy());
    fireEvent.click(getByTestId("stop-nightly"));
    expect(screen.getByTestId("stop-confirm-nightly").textContent).toContain("Stop this run?");
    fireEvent.keyDown(document, { key: "Escape" });
    await waitFor(() => expect(screen.queryByTestId("stop-confirm-nightly")).toBe(null));
    expect(vi.mocked(stopAutomationRun).mock.calls).toHaveLength(0);
  });

  // test-plan #F4
  it("F4: the notice reports the honest outcome; Stop is disabled while pending", async () => {
    const { stopAutomationRun } = await import("../client/api.js");
    const texts: Record<string, string> = {};
    for (const outcome of ["killed", "not-found", "unconfirmed"] as const) {
      let resolve!: (v: { ok: boolean; outcome: typeof outcome }) => void;
      vi.mocked(stopAutomationRun).mockImplementationOnce(() => new Promise((r) => { resolve = r; }));
      const { getByTestId, unmount } = renderBoard({ params });
      await waitFor(() => expect(getByTestId("stop-nightly")).toBeTruthy());
      fireEvent.click(getByTestId("stop-nightly"));
      fireEvent.click(screen.getByTestId("stop-confirm-yes-nightly"));
      await waitFor(() => expect((getByTestId("stop-nightly") as HTMLButtonElement).disabled).toBe(true));
      resolve({ ok: true, outcome });
      await waitFor(() => expect(getByTestId("automation-stop-notice-nightly").textContent?.length).toBeGreaterThan(0));
      texts[outcome] = getByTestId("automation-stop-notice-nightly").textContent ?? "";
      unmount();
    }
    expect(texts.killed).toContain("process is gone");
    expect(texts["not-found"]).not.toContain("process is gone");
    expect(texts.unconfirmed).not.toContain("process is gone");
    expect(texts.unconfirmed).toContain("may still be running");
  });

  // test-plan #F5
  it("F5: after Stop and refetch the card converges to stopped + Run now, no orphan notice", async () => {
    const { stopAutomationRun } = await import("../client/api.js");
    vi.mocked(stopAutomationRun).mockImplementationOnce(async () => {
      vi.mocked(listRunsMock).mockImplementation(async (scope: string) => (scope === "folder" ? [stopped] : []));
      return { ok: true, outcome: "killed" };
    });
    const { getByTestId, queryByTestId } = renderBoard({ params });
    await waitFor(() => expect(getByTestId("stop-nightly")).toBeTruthy());
    fireEvent.click(getByTestId("stop-nightly"));
    fireEvent.click(screen.getByTestId("stop-confirm-yes-nightly"));
    await waitFor(() => expect(getByTestId("run-now-nightly").textContent).toContain("Run now"));
    expect(queryByTestId("automation-orphan-notice-nightly")).toBe(null);
    expect(getByTestId("automation-run-orph").textContent).toContain("stopped");
  });

  // test-plan #X6
  it("X6: a rejected stop request shows an error notice and Stop is still offered", async () => {
    const { stopAutomationRun } = await import("../client/api.js");
    vi.mocked(stopAutomationRun).mockRejectedValueOnce(new Error("network down"));
    const { getByTestId } = renderBoard({ params });
    await waitFor(() => expect(getByTestId("stop-nightly")).toBeTruthy());
    fireEvent.click(getByTestId("stop-nightly"));
    fireEvent.click(screen.getByTestId("stop-confirm-yes-nightly"));
    await waitFor(() => expect(getByTestId("automation-stop-notice-nightly").textContent).toContain("network down"));
    expect(getByTestId("automation-stop-notice-nightly").getAttribute("data-tone")).toBe("error");
    expect((getByTestId("stop-nightly") as HTMLButtonElement).disabled).toBe(false);
  });
});

// A single-action automation is a PARENT occurrence whose sessionId lives on
// the child; the card summary + orphan notice must resolve through the child.
// See change: polish-automation-board (sessionBearer).
describe("AutomationBoard parent-occurrence session bearer", () => {
  const now = Date.now();
  function parentOrphan(childConnected: boolean): RunRecord {
    const kid: RunRecord = {
      runId: "occ-c0", name: "nightly", status: "running", dir: "/d/occ/c0", startedAt: now - 600_000,
      parentRunId: "occ", sessionId: "s-kid", orphaned: true, sessionConnected: childConnected, tracked: false,
    };
    return {
      runId: "occ", name: "nightly", status: "running", dir: "/d/occ", startedAt: now - 600_000,
      orphaned: true, tracked: false, scope: "folder", children: ["occ-c0"], childRuns: [kid],
    };
  }

  it("the orphan notice + session link come from the child, not the parent", async () => {
    vi.mocked(listRunsMock).mockImplementation(async (scope: string) => (scope === "folder" ? [parentOrphan(true)] : []));
    const { getByTestId } = renderBoard({ params });
    await waitFor(() => expect(getByTestId("automation-orphan-notice-nightly")).toBeTruthy());
    // Parent has no sessionId; the notice still reads "still connected" from the child.
    expect(getByTestId("automation-orphan-notice-nightly").textContent).toContain("still connected");
    expect(getByTestId("orphan-session-nightly")).toBeTruthy();
    fireEvent.click(getByTestId("orphan-session-nightly"));
    // The child is orphaned (not tracked-running) → archived view.
    expect(`${window.location.pathname}${window.location.search}`).toBe("/session/s-kid?archived=1");
  });

  it("a disconnected child makes the notice say so", async () => {
    vi.mocked(listRunsMock).mockImplementation(async (scope: string) => (scope === "folder" ? [parentOrphan(false)] : []));
    const { getByTestId } = renderBoard({ params });
    await waitFor(() => expect(getByTestId("automation-orphan-notice-nightly")).toBeTruthy());
    expect(getByTestId("automation-orphan-notice-nightly").textContent).toContain("not connected");
  });
});

// Selection uses the selected-chip recipe (accent border + accent-soft header
// row + bold name + aria-current), never the session card's neon FX.
// See change: use-selector-style-for-automation-selection.
describe("AutomationBoard selection style", () => {
  const def = (name: string): DiscoveredAutomation => ({
    name, scope: "folder", dir: `/r/.pi/automation/${name}`, valid: true, config: nightlyConfig,
  });
  const FX = `.${HOST_FX_CLASSES.glow}, .${HOST_FX_CLASSES.glowOuter}, .${HOST_FX_CLASSES.ring}`;
  const SOFT = '[class*="bg-[var(--accent-soft)]"]';

  async function mountBoard(list: DiscoveredAutomation[], runRows: RunRecord[] = []) {
    vi.mocked(fetchAutomations).mockResolvedValueOnce({ ok: true, automations: list });
    vi.mocked(listRunsMock).mockImplementation(async (scope: string) => (scope === "folder" ? runRows : []));
    const view = renderBoard({ params });
    await waitFor(() => expect(view.getByTestId(`automation-def-${list[0]!.name}`)).toBeTruthy());
    return view;
  }

  // test-plan #E1
  it("E1: the selected card uses the selector style, not the neon FX", async () => {
    const { getByTestId } = await mountBoard([def("a"), def("b")]);
    fireEvent.click(getByTestId("automation-def-a"));
    const a = getByTestId("automation-def-a");
    expect(a.getAttribute("aria-current")).toBe("true");
    expect(a.className).toContain("border-[var(--accent)]");
    expect(getByTestId("automation-header-a").className).toContain("bg-[var(--accent-soft)]");
    expect(getByTestId("automation-name-a").className).toContain("font-bold");
    expect(a.querySelectorAll(FX)).toHaveLength(0);
  });

  // test-plan #E2
  it("E2: selection moves between cards", async () => {
    const { getByTestId, container } = await mountBoard([def("a"), def("b")]);
    fireEvent.click(getByTestId("automation-def-a"));
    fireEvent.click(getByTestId("automation-def-b"));
    const current = container.querySelectorAll("[aria-current]");
    expect(current).toHaveLength(1);
    expect(current[0]).toBe(getByTestId("automation-def-b"));
    const a = getByTestId("automation-def-a");
    expect(a.className).toContain("border-[var(--border-secondary)]");
    expect(a.hasAttribute("aria-current")).toBe(false);
    expect(a.querySelectorAll(SOFT)).toHaveLength(0);
    const name = getByTestId("automation-name-a").className;
    expect(name).toContain("font-semibold");
    expect(name).not.toContain("font-bold");
  });

  // test-plan #E3
  it("E3: a fresh board carries no selection marker", async () => {
    const { container } = await mountBoard([def("a"), def("b"), def("c")]);
    expect(container.querySelectorAll("[aria-current]")).toHaveLength(0);
    expect(container.querySelectorAll(SOFT)).toHaveLength(0);
    expect(container.querySelectorAll(FX)).toHaveLength(0);
  });

  // test-plan #E4
  it("E4: the selected card body keeps its surface; the run link sits outside the soft fill", async () => {
    const done: RunRecord = { runId: "a-done", name: "a", status: "done", dir: "/d/a", startedAt: 1, endedAt: 2 };
    const { getByTestId } = await mountBoard([def("a")], [done]);
    await waitFor(() => expect(getByTestId("run-result-a-done")).toBeTruthy());
    fireEvent.click(getByTestId("automation-def-a"));
    const a = getByTestId("automation-def-a");
    expect(a.className).toContain("bg-[var(--bg-secondary)]");
    const soft = a.querySelectorAll(SOFT);
    expect(soft).toHaveLength(1);
    expect(soft[0]!.contains(getByTestId("run-result-a-done"))).toBe(false);
  });

  // test-plan #F1
  it("F1: a selected running card keeps its stripe and gains no FX layer", async () => {
    const live: RunRecord = { runId: "a-live", name: "a", status: "running", dir: "/d/a", startedAt: 1, tracked: true };
    const { getByTestId } = await mountBoard([def("a")], [live]);
    await waitFor(() => expect(getByTestId("stop-a")).toBeTruthy());
    fireEvent.click(getByTestId("automation-def-a"));
    const a = getByTestId("automation-def-a");
    expect(getByTestId("automation-rail-stripe-a")).toBeTruthy();
    expect(getByTestId("automation-pill-stripe-a")).toBeTruthy();
    expect(a.getAttribute("aria-current")).toBe("true");
    expect(a.querySelectorAll(FX)).toHaveLength(0);
  });

  // test-plan #F2
  // inline-automation-editor (design D3): the editing card is the selected card.
  it("F2: clicking another card's name opens that card's editor and selects it", async () => {
    const { getByTestId } = await mountBoard([def("a"), def("b")]);
    fireEvent.click(getByTestId("automation-def-a"));
    fireEvent.click(getByTestId("automation-name-b"));
    expect(getByTestId("automation-def-b").getAttribute("aria-current")).toBe("true");
    expect(getByTestId("automation-def-a").hasAttribute("aria-current")).toBe(false);
  });
});


// Loading / error / Retry states. See change: fix-ui-status-indicators (#1155, design D5;
// test-plan #S21-S26, #S38-S40, #S47).
describe("AutomationBoard load states", () => {
  const nightly = automations;
  const never = () => new Promise<never>(() => {});
  const failed = { ok: false as const, error: "HTTP 503" };
  const ok = (list: DiscoveredAutomation[] = nightly) => ({ ok: true as const, automations: list });

  it("a pending fetch shows the loading state, board chrome, and no empty/error state", async () => {
    vi.mocked(fetchAutomations).mockImplementationOnce(never);
    const { getByTestId, queryByTestId } = renderBoard({ params, onBack: vi.fn() });
    expect(getByTestId("automation-loading")).toBeTruthy();
    expect(getByTestId("automation-board-back")).toBeTruthy();
    expect(getByTestId("automation-create-btn")).toBeTruthy();
    expect(queryByTestId("automation-empty")).toBeNull();
    expect(queryByTestId("automation-error")).toBeNull();
  });

  it.each([
    ["a failed result", () => vi.mocked(fetchAutomations).mockResolvedValueOnce(failed)],
    ["a rejected fetch", () => vi.mocked(fetchAutomations).mockRejectedValueOnce(new Error("net"))],
  ])("%s → error + Retry, never the empty state, runs not requested", async (_l, arrange) => {
    arrange();
    const { getByTestId, queryByTestId, queryByText } = renderBoard({ params });
    await waitFor(() => expect(getByTestId("automation-error")).toBeTruthy());
    expect(getByTestId("automation-retry")).toBeTruthy();
    expect(queryByTestId("automation-empty")).toBeNull();
    expect(queryByText("No automations in this folder.")).toBeNull();
    expect(vi.mocked(listRunsMock)).not.toHaveBeenCalled();
  });

  it("Retry shows loading until settle, then the cards; the error is gone", async () => {
    let release!: (v: { ok: true; automations: DiscoveredAutomation[] }) => void;
    vi.mocked(fetchAutomations).mockResolvedValueOnce(failed);
    vi.mocked(fetchAutomations).mockImplementationOnce(() => new Promise((r) => (release = r)));
    const { getByTestId, queryByTestId } = renderBoard({ params });
    await waitFor(() => expect(getByTestId("automation-retry")).toBeTruthy());
    fireEvent.click(getByTestId("automation-retry"));
    await waitFor(() => expect(getByTestId("automation-loading")).toBeTruthy());
    release(ok());
    await waitFor(() => expect(getByTestId("automation-def-nightly")).toBeTruthy());
    expect(getByTestId("automation-def-broken")).toBeTruthy();
    expect(queryByTestId("automation-error")).toBeNull();
    expect(queryByTestId("automation-loading")).toBeNull();
  });

  it("Retry failing again returns to the error state with Retry still enabled", async () => {
    vi.mocked(fetchAutomations).mockResolvedValueOnce(failed).mockResolvedValueOnce(failed);
    const { getByTestId } = renderBoard({ params });
    await waitFor(() => expect(getByTestId("automation-retry")).toBeTruthy());
    fireEvent.click(getByTestId("automation-retry"));
    await waitFor(() => expect(getByTestId("automation-error")).toBeTruthy());
    expect((getByTestId("automation-retry") as HTMLButtonElement).disabled).toBe(false);
  });

  it("Retry double-click converges to one ready list, no duplicate rows", async () => {
    vi.mocked(fetchAutomations).mockResolvedValueOnce(failed);
    const { getByTestId, queryByTestId, getAllByTestId } = renderBoard({ params });
    await waitFor(() => expect(getByTestId("automation-retry")).toBeTruthy());
    const btn = getByTestId("automation-retry");
    fireEvent.click(btn);
    fireEvent.click(btn);
    await waitFor(() => expect(getByTestId("automation-def-nightly")).toBeTruthy());
    expect(getAllByTestId("automation-def-nightly")).toHaveLength(1);
    expect(queryByTestId("automation-loading")).toBeNull();
  });

  it("an empty success shows the empty state with Create, not the error", async () => {
    vi.mocked(fetchAutomations).mockResolvedValueOnce(ok([]));
    const { getByTestId, queryByTestId } = renderBoard({ params });
    await waitFor(() => expect(getByTestId("automation-empty")).toBeTruthy());
    expect(getByTestId("automation-empty-create")).toBeTruthy();
    expect(queryByTestId("automation-error")).toBeNull();
  });

  it("a mutation refresh revalidates in place: no loading flash", async () => {
    vi.mocked(listRunsMock).mockImplementation(async (scope: string) =>
      scope === "folder" ? [{ runId: "2026-06-21-nightly", name: "nightly", status: "running", dir: "/d3", startedAt: 3 } as RunRecord] : [],
    );
    const { getByTestId, queryByTestId } = renderBoard({ params });
    await waitFor(() => expect(getByTestId("stop-nightly")).toBeTruthy());
    const seenLoading: boolean[] = [];
    const obs = new MutationObserver(() => seenLoading.push(!!document.querySelector('[data-testid="automation-loading"]')));
    obs.observe(document.body, { childList: true, subtree: true });
    const calls = vi.mocked(fetchAutomations).mock.calls.length;
    fireEvent.click(getByTestId("stop-nightly"));
    await waitFor(() => expect(vi.mocked(fetchAutomations).mock.calls.length).toBe(calls + 1));
    await waitFor(() => expect(getByTestId("automation-def-nightly")).toBeTruthy());
    obs.disconnect();
    expect(seenLoading.some(Boolean)).toBe(false);
    expect(queryByTestId("automation-loading")).toBeNull();
  });

  it("a failed mutation reload clears the list, shows the error and skips runs", async () => {
    const { getByTestId, queryByTestId } = renderBoard({ params });
    await waitFor(() => expect(getByTestId("run-now-nightly")).toBeTruthy());
    vi.mocked(fetchAutomations).mockResolvedValueOnce(failed);
    const runsCalls = vi.mocked(listRunsMock).mock.calls.length;
    fireEvent.click(getByTestId("run-now-nightly"));
    await waitFor(() => expect(getByTestId("automation-error")).toBeTruthy());
    expect(queryByTestId("automation-def-nightly")).toBeNull();
    expect(vi.mocked(listRunsMock).mock.calls.length).toBe(runsCalls);
  });

  it("a cwd change clears the list, shows loading, and ignores a late stale response", async () => {
    let resolveA!: (v: ReturnType<typeof ok>) => void;
    const aList = [{ ...nightly[0]!, name: "only-in-a" }];
    vi.mocked(fetchAutomations).mockImplementationOnce(() => new Promise((r) => (resolveA = r)));
    const view = renderBoard({ params, cwd: "/a" });
    expect(view.getByTestId("automation-loading")).toBeTruthy();
    vi.mocked(fetchAutomations).mockImplementationOnce(async () => ok([{ ...nightly[0]!, name: "only-in-b" }]));
    view.rerender(
      withUiPrimitiveProvider(
        {
          [UI_PRIMITIVE_KEYS.popover]: Popover,
          [UI_PRIMITIVE_KEYS.dialog]: Dialog as never,
          [UI_PRIMITIVE_KEYS.markdownContent]: MockMarkdown as never,
          [UI_PRIMITIVE_KEYS.modelSelector]: (() => null) as never,
          [UI_PRIMITIVE_KEYS.thinkingLevelSelector]: (() => null) as never,
        },
        <AutomationBoard params={params} cwd="/b" />,
      ),
    );
    await waitFor(() => expect(view.getByTestId("automation-def-only-in-b")).toBeTruthy());
    resolveA(ok(aList)); // A settles late
    await new Promise((r) => setTimeout(r, 20));
    expect(view.queryByTestId("automation-def-only-in-a")).toBeNull();
    expect(view.getByTestId("automation-def-only-in-b")).toBeTruthy();
    expect(view.queryByTestId("automation-error")).toBeNull();
  });
});

// One inline editor per board with an unsaved-changes guard, the draft card and
// `?new=1`. See change: inline-automation-editor (test-plan #E6-#E9, #F1-#F8, #X1-#X6).
describe("AutomationBoard inline editor", () => {
  const card = (name: string): DiscoveredAutomation => ({
    name, scope: "folder", dir: `/r/.pi/automation/${name}`, valid: true, config: nightlyConfig,
  });
  const doneRun = (name: string): RunRecord => ({ runId: `r-${name}`, name, status: "done", dir: `/d/${name}`, startedAt: 1, endedAt: 2 });
  const boardPath = `/folder/${encodeFolderPath("/r")}/automations`;
  const editorOf = (name: string) => `automation-editor-folder:${name}`;
  const openEditors = () => [...document.querySelectorAll('[data-testid^="automation-editor-"]')].map((e) => e.getAttribute("data-testid"));

  afterEach(() => {
    vi.mocked(fetchAutomations).mockImplementation(async () => ({ ok: true, automations }));
    vi.mocked(getAutomationDefinition).mockImplementation(async () => ({ config: nightlyConfig, promptBody: "x" }));
    vi.mocked(updateAutomation).mockImplementation(async () => ({ ok: true }));
  });

  async function mount(list = [card("a"), card("b")], runRows: RunRecord[] = [], extra: Partial<React.ComponentProps<typeof AutomationBoard>> = {}) {
    vi.mocked(fetchAutomations).mockImplementation(async () => ({ ok: true, automations: list }));
    vi.mocked(listRunsMock).mockImplementation(async (scope: string) => (scope === "folder" ? runRows : []));
    const view = renderBoard({ params, ...extra });
    await waitFor(() => expect(view.getByTestId(`automation-def-${list[0]!.name}`)).toBeTruthy());
    return view;
  }
  async function openEditor(view: ReturnType<typeof renderBoard>, name: string) {
    fireEvent.click(view.getByTestId(`edit-${name}`));
    await waitFor(() => expect(view.getByTestId(editorOf(name))).toBeTruthy());
    await waitFor(() => expect(view.queryByTestId("editor-loading")).toBeNull());
  }
  /** 1 change = prompt; 2 = prompt + raw cron. */
  async function makeDirty(view: ReturnType<typeof renderBoard>, n: 1 | 2) {
    fireEvent.change(view.getByTestId("create-prompt"), { target: { value: "changed" } });
    if (n === 2) fireEvent.change(view.getByTestId("create-cron"), { target: { value: "30 9 * * *" } });
    await waitFor(() => expect(view.getByTestId("editor-dirty-count").textContent).toBe(n === 1 ? "1 unsaved change" : "2 unsaved changes"));
  }

  it("E6: re-requesting the open editor only focuses the section", async () => {
    const view = await mount();
    await openEditor(view, "a");
    await makeDirty(view, 1);
    fireEvent.click(view.getByTestId("automation-name-a"));
    fireEvent.click(view.getByTestId("automation-summary-a"));
    await waitFor(() => expect(view.getByTestId("group-trigger").contains(document.activeElement)).toBe(true));
    expect(view.queryByTestId("editor-guard")).toBeNull();
    expect(view.getByTestId("editor-dirty-count").textContent).toBe("1 unsaved change");
  });

  it("E7: ?new=1 on an empty folder keeps the explainer and shows the draft after it", async () => {
    vi.mocked(fetchAutomations).mockImplementation(async () => ({ ok: true, automations: [] }));
    const loc = memoryLocation({ path: `${boardPath}?new=1`, record: true });
    const view = renderBoard({ params }, loc);
    const draft = await waitFor(() => view.getByTestId("automation-draft"));
    const empty = view.getByTestId("automation-empty");
    expect(empty.compareDocumentPosition(draft) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(view.queryByTestId("create-automation-dialog")).toBeNull();
  });

  it("E9: an editing card hides Run now, Disable and the last run; Stop stays", async () => {
    const running: RunRecord = { runId: "r-b", name: "b", status: "running", dir: "/d/b", startedAt: 3 };
    const view = await mount([card("a"), card("b")], [doneRun("a"), running]);
    await openEditor(view, "a");
    for (const id of ["run-now-a", "toggle-a", "automation-last-run-a"]) expect(view.queryByTestId(id)).toBeNull();
    fireEvent.click(view.getByTestId("edit-a"));
    await waitFor(() => expect(view.queryByTestId(editorOf("a"))).toBeNull());
    for (const id of ["run-now-a", "toggle-a", "automation-last-run-a"]) expect(view.getByTestId(id)).toBeTruthy();
    await openEditor(view, "b");
    expect(view.getByTestId("stop-b")).toBeTruthy();
  });

  it("F1: a clean editor switches immediately; one editor at a time", async () => {
    const view = await mount();
    await openEditor(view, "a");
    await openEditor(view, "b");
    expect(openEditors()).toEqual([editorOf("b")]);
    expect(view.getByTestId("edit-a").textContent).toBe("Edit");
    expect(view.getByTestId("edit-a").getAttribute("aria-expanded")).toBe("false");
  });

  it("F2 + F3: a dirty editor warns before switching; Discard continues without saving", async () => {
    const view = await mount();
    await openEditor(view, "a");
    await makeDirty(view, 2);
    fireEvent.click(view.getByTestId("edit-b"));
    const guard = view.getByTestId("editor-guard");
    expect(view.getByTestId(editorOf("a")).contains(guard)).toBe(true);
    expect(guard.textContent).toContain("2 unsaved changes");
    expect(view.queryByTestId(editorOf("b"))).toBeNull();
    fireEvent.click(view.getByTestId("editor-guard-discard"));
    await waitFor(() => expect(view.getByTestId(editorOf("b"))).toBeTruthy());
    expect(view.queryByTestId(editorOf("a"))).toBeNull();
    expect(vi.mocked(updateAutomation)).not.toHaveBeenCalled();
  });

  it("F4: Close editor and Cancel on a dirty editor both warn with Save & close", async () => {
    for (const trigger of ["edit-a", "editor-cancel"]) {
      const view = await mount();
      await openEditor(view, "a");
      await makeDirty(view, 1);
      fireEvent.click(view.getByTestId(trigger));
      expect(view.getByTestId("editor-guard")).toBeTruthy();
      expect(view.getByTestId("editor-guard-save").textContent).toBe("Save & close");
      expect(view.getByTestId(editorOf("a"))).toBeTruthy();
      cleanup();
    }
  });

  it("F5 + F6: Edit expands the card in place, focuses Trigger; Close editor restores card and focus", async () => {
    const list = [card("daily-continuity"), card("x"), card("y")];
    const view = await mount(list, [doneRun("daily-continuity")]);
    await openEditor(view, "daily-continuity");
    const edit = view.getByTestId("edit-daily-continuity");
    expect(view.getByTestId("automation-def-daily-continuity").contains(view.getByTestId(editorOf("daily-continuity")))).toBe(true);
    expect(edit.textContent).toBe("Close editor");
    expect(edit.getAttribute("aria-expanded")).toBe("true");
    await waitFor(() => expect(view.getByTestId("group-trigger").contains(document.activeElement)).toBe(true));
    fireEvent.click(edit);
    await waitFor(() => expect(view.queryByTestId(editorOf("daily-continuity"))).toBeNull());
    expect(view.getByTestId("automation-last-run-daily-continuity")).toBeTruthy();
    expect(document.activeElement).toBe(view.getByTestId("edit-daily-continuity"));
  });

  it("F7: clicks inside the editor do not re-select", async () => {
    const view = await mount();
    fireEvent.click(view.getByTestId("automation-def-b"));
    await openEditor(view, "a");
    expect(view.getByTestId("automation-def-a").getAttribute("aria-current")).toBe("true");
    fireEvent.click(view.getByTestId("create-prompt"));
    expect(view.getByTestId("automation-def-a").getAttribute("aria-current")).toBe("true");
    expect(view.getByTestId("automation-def-b").hasAttribute("aria-current")).toBe(false);
  });

  it("F8: ?new=1 waits for the list, opens the draft and is consumed with replace", async () => {
    vi.mocked(fetchAutomations).mockImplementation(
      () => new Promise((r) => setTimeout(() => r({ ok: true, automations }), 50)),
    );
    const loc = memoryLocation({ path: `${boardPath}?new=1`, record: true });
    const view = renderBoard({ params }, loc);
    expect(view.getByTestId("automation-loading")).toBeTruthy();
    expect(view.queryByTestId("automation-draft")).toBeNull();
    await waitFor(() => expect(view.getByTestId("automation-draft")).toBeTruthy());
    // Consumed with `replace`: history holds the bare board path only.
    expect(loc.history).toEqual([boardPath]);
  });

  it("X1: a failed Save & switch keeps the edits and the error; B does not open", async () => {
    vi.mocked(updateAutomation).mockImplementation(async () => ({ ok: false, error: "disk full" }));
    const view = await mount();
    await openEditor(view, "a");
    await makeDirty(view, 2);
    fireEvent.click(view.getByTestId("edit-b"));
    fireEvent.click(view.getByTestId("editor-guard-save"));
    await waitFor(() => expect(view.getByTestId("create-error").textContent).toBe("disk full"));
    expect(view.getByTestId(editorOf("a"))).toBeTruthy();
    expect((view.getByTestId("create-prompt") as HTMLTextAreaElement).value).toBe("changed");
    expect(view.queryByTestId(editorOf("b"))).toBeNull();
  });

  it("X2: a failed definition fetch shows Retry + Close in the card; Retry opens the editor", async () => {
    vi.mocked(getAutomationDefinition).mockImplementationOnce(async () => null);
    const view = await mount();
    fireEvent.click(view.getByTestId("edit-a"));
    await waitFor(() => expect(view.getByTestId("card-editor-error-a")).toBeTruthy());
    expect(view.getByTestId("card-editor-close-a")).toBeTruthy();
    expect(view.queryByTestId("create-prompt")).toBeNull();
    fireEvent.click(view.getByTestId("card-editor-retry-a"));
    await waitFor(() => expect(view.getByTestId(editorOf("a"))).toBeTruthy());
  });

  it("X3: a slow definition is superseded by a later request", async () => {
    vi.mocked(getAutomationDefinition).mockImplementation(async (_s, _c, name) => {
      if (name === "a") await new Promise((r) => setTimeout(r, 300));
      return { config: nightlyConfig, promptBody: name };
    });
    const view = await mount();
    fireEvent.click(view.getByTestId("edit-a"));
    fireEvent.click(view.getByTestId("edit-b"));
    await waitFor(() => expect(view.getByTestId(editorOf("b"))).toBeTruthy());
    await act(async () => {
      await new Promise((r) => setTimeout(r, 350));
    });
    expect(openEditors()).toEqual([editorOf("b")]);
  });

  it("X4: a failed load with ?new=1 shows the error, no draft, and strips the param", async () => {
    vi.mocked(fetchAutomations).mockImplementation(async () => ({ ok: false as const, error: "HTTP 503" }));
    const loc = memoryLocation({ path: `${boardPath}?new=1`, record: true });
    const view = renderBoard({ params }, loc);
    await waitFor(() => expect(view.getByTestId("automation-error")).toBeTruthy());
    expect(view.getByTestId("automation-retry")).toBeTruthy();
    await waitFor(() => expect(loc.history).toEqual([boardPath]));
    expect(view.queryByTestId("automation-draft")).toBeNull();
  });

  it("X5: a folder switch drops the open editor without saving", async () => {
    const view = await mount([card("foo")], [], { cwd: "/w/a" });
    await openEditor(view, "foo");
    await makeDirty(view, 1);
    view.rerender(boardTree({ params, cwd: "/w/b" }));
    await waitFor(() => expect(vi.mocked(fetchAutomations)).toHaveBeenCalledWith("/w/b"));
    await waitFor(() => expect(view.getByTestId("automation-def-foo")).toBeTruthy());
    expect(openEditors()).toEqual([]);
    expect(vi.mocked(updateAutomation)).not.toHaveBeenCalled();
  });

  it("X6: Back is not intercepted by a dirty editor", async () => {
    const onBack = vi.fn();
    const view = await mount([card("a"), card("b")], [], { onBack });
    await openEditor(view, "a");
    await makeDirty(view, 1);
    fireEvent.click(view.getByTestId("automation-board-back"));
    expect(onBack).toHaveBeenCalledTimes(1);
    expect(view.queryByTestId("editor-guard")).toBeNull();
  });

  it("+ Create opens the draft above the list; Create removes it and focuses the new card's Edit", async () => {
    const view = await mount();
    fireEvent.click(view.getByTestId("automation-create-btn"));
    const draft = await waitFor(() => view.getByTestId("automation-draft"));
    expect(draft.compareDocumentPosition(view.getByTestId("automation-list")) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    await waitFor(() => expect(view.queryByTestId("editor-loading")).toBeNull());
    vi.mocked(fetchAutomations).mockImplementation(async () => ({ ok: true, automations: [card("a"), card("b"), card("fresh")] }));
    fireEvent.change(view.getByTestId("create-name"), { target: { value: "fresh" } });
    fireEvent.click(view.getByTestId("create-submit"));
    await waitFor(() => expect(view.queryByTestId("automation-draft")).toBeNull());
    await waitFor(() => expect(document.activeElement).toBe(view.getByTestId("edit-fresh")));
  });
});

// test-plan #E35: the card shows the server-computed `actionSummary` a contribution's
// `summarize` produced; the board knows no action kind. See change: externalize-flows-and-subagents (C9).
describe("AutomationBoard action summary (E35)", () => {
  const withAction = (action: unknown, extra: Partial<DiscoveredAutomation> = {}): DiscoveredAutomation[] => [
    {
      name: "x",
      scope: "folder",
      dir: "/r/.pi/automation/x",
      valid: true,
      config: { ...nightlyConfig, action } as AutomationConfig,
      ...extra,
    },
  ];
  async function summaryOf(list: DiscoveredAutomation[]): Promise<string | null> {
    vi.mocked(fetchAutomations).mockResolvedValueOnce({ ok: true, automations: list });
    const { getByTestId } = renderBoard({ params });
    await waitFor(() => expect(getByTestId("automation-action-x")).toBeTruthy());
    return getByTestId("automation-action-x").textContent;
  }

  it("shows the server-computed summary", async () => {
    expect(
      await summaryOf(withAction({ kind: "flows.run", payload: { flow: "nightly" } }, { actionSummary: "flow nightly" })),
    ).toBe("flow nightly");
  });

  it("falls back to the kind when no summary was computed (no contribution / summarize threw)", async () => {
    expect(await summaryOf(withAction({ kind: "flows.run", payload: { flow: "nightly" } }))).toBe("flows.run");
  });

  it("fan-out shows N actions", async () => {
    const list = withAction({ kind: "prompt" });
    list[0].config = { ...nightlyConfig, actions: [{ kind: "a" }, { kind: "b" }, { kind: "c" }] } as unknown as AutomationConfig;
    expect(await summaryOf(list)).toBe("3 actions");
  });
});
