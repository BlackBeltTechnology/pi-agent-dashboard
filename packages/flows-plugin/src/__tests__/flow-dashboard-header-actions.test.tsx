/**
 * Live and opened-not-started flow panel headers carry Open flow… and Edit…:
 * while a flow runs Open flow… is disabled ("A flow is running"), Edit… stays
 * enabled, Abort is present. The opened header swaps the opened flow.
 * See change: flows-dock-chip-and-panel-actions (test-plan E24).
 */

import { registerUiPrimitive } from "@blackbelt-technology/dashboard-plugin-runtime";
import { initPluginConfigs, publishSessionEvents } from "@blackbelt-technology/dashboard-plugin-runtime/host";
import { UI_PRIMITIVE_KEYS } from "@blackbelt-technology/pi-dashboard-shared/dashboard-plugin/ui-primitives.js";
import type { DashboardSession } from "@blackbelt-technology/pi-dashboard-shared/types.js";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const mobile = vi.hoisted(() => ({ value: false }));
vi.mock("@blackbelt-technology/pi-dashboard-client-utils/useMobile", () => ({ useMobile: () => mobile.value }));

import { __resetAskStoreForTests, askSession, handleAskResult } from "../client/ask-session-store.js";
import { FlowDashboardClaim } from "../client/FlowDashboard.js";
import { __resetFlowAttachStoreForTests, getAttachment, setAttachment } from "../client/flow-attach-store.js";
import { flowCollapseKey } from "../client/flow-collapse-storage.js";
import { SessionFlowActionsClaim } from "../client/SessionFlowActions.js";
import { completed, editMode, entry, ev, fetchMock, publishCatalog, registry, started, tree, useIsolatedLocalStorage } from "./flows-test-harness.js";

useIsolatedLocalStorage();

beforeAll(() => {
  Element.prototype.scrollIntoView = () => {};
  for (const k of [UI_PRIMITIVE_KEYS.markdownContent, UI_PRIMITIVE_KEYS.zoomControls, UI_PRIMITIVE_KEYS.agentCard] as const) {
    registerUiPrimitive(registry, k, (() => null) as never);
  }
  registerUiPrimitive(registry, UI_PRIMITIVE_KEYS.formatDuration, ((ms: number) => `${ms}ms`) as never);
  registerUiPrimitive(registry, UI_PRIMITIVE_KEYS.formatTokens, ((x: number) => `${x}`) as never);
});
beforeEach(() => {
  localStorage.clear();
  __resetFlowAttachStoreForTests();
  initPluginConfigs({ flows: {} });
  editMode.served = true;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) => {
      if (String(url).startsWith("/api/plugins/flows/edit-mode-state")) return fetchMock(url);
      if (String(url).startsWith("/api/plugins/flows/files")) {
        return { status: 200, json: async () => ({ success: true, data: { reported: true, agents: {}, handlers: {} } }) };
      }
      const content = "name: ship-it\ndescription: d\nsteps:\n  - id: alpha\n    type: agent\n    agent: e2e-alpha\n";
      return { status: 200, json: async () => ({ success: true, data: { content } }) };
    }),
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  mobile.value = false;
  __resetAskStoreForTests();
});

let n = 0;
const q = (id: string) => screen.queryByTestId(id) as HTMLButtonElement | null;

describe("live header (E24)", () => {
  it("running: Open flow… disabled with the reason, Edit… enabled, Abort present", () => {
    const sid = `hdr-S-${++n}`;
    publishCatalog(sid, [entry("batch:apply"), entry("ship-it")]);
    publishSessionEvents(sid, [started("batch:apply", 10, 3)]);
    render(tree(<FlowDashboardClaim session={{ id: sid } as DashboardSession} />));
    expect(q("flow-header-actions-live")).toBeTruthy();
    expect(q("flow-header-open")?.disabled).toBe(true);
    expect(q("flow-header-open")?.title).toBe("A flow is running");
    expect(q("flow-header-edit-button")?.disabled).toBe(false);
    expect(screen.getByTitle("Abort flow")).toBeTruthy();
    expect(q("flow-header-run-again")).toBeNull();
  });
});

describe("opened-not-started header", () => {
  it("offers Open flow… and Edit… beside Run; Open swaps the opened flow", async () => {
    const sid = `hdr-S-${++n}`;
    publishCatalog(sid, [entry("ship-it"), entry("batch:apply")]);
    act(() => setAttachment(sid, { id: "a1", name: "ship-it", source: "/p/ship-it/flow.yaml", baselineStartedAt: 0 }));
    render(tree(<FlowDashboardClaim session={{ id: sid } as DashboardSession} />));
    await screen.findByTestId("flow-header-actions-idle");
    expect(q("flow-header-open")?.disabled).toBe(false);
    expect(q("flow-header-edit-button")).toBeTruthy();
    fireEvent.click(q("flow-header-open") as HTMLButtonElement);
    fireEvent.click(await screen.findByText(/^batch:apply\|/));
    expect(getAttachment(sid)?.name).toBe("batch:apply");
  });
});

describe("view-only (path-opened) not-started header (add-flow-open-tool E20)", () => {
  const auto = () => screen.queryByText("AUTO");
  it("view-only: no Run, no AUTO, no Edit…; label, Close and Open flow… present", async () => {
    const sid = `hdr-S-${++n}`;
    publishCatalog(sid, [entry("ship-it")]);
    act(() =>
      setAttachment(sid, { id: "v1", name: "flows/a/flow.yaml", source: "/w/flows/a/flow.yaml", baselineStartedAt: 0, viewOnly: true }),
    );
    render(tree(<FlowDashboardClaim session={{ id: sid } as DashboardSession} />));
    await screen.findByTestId("flow-header-actions-idle");
    expect(q("flow-idle-run")).toBeNull();
    expect(auto()).toBeNull();
    expect(q("flow-header-edit-button")).toBeNull();
    expect(q("flow-view-only-label")?.textContent).toBe("view only - not registered");
    expect(q("flow-idle-close")).toBeTruthy();
    expect(q("flow-header-open")).toBeTruthy();
  });

  it("F7/X12: a view-only definition the plugin refuses shows the load error, the re-open hint and Close; no host fallback", async () => {
    const f = vi.fn(async (url: string) => {
      if (String(url).startsWith("/api/plugins/flows/files")) {
        return { status: 200, json: async () => ({ success: true, data: { reported: true, agents: {}, handlers: {} } }) };
      }
      return { status: 403, json: async () => ({ success: false, error: "not a flow file of this session" }) };
    });
    vi.stubGlobal("fetch", f);
    const sid = `hdr-S-${++n}`;
    act(() =>
      setAttachment(sid, { id: "v2", name: "flows/a/flow.yaml", source: "/w/flows/a/flow.yaml", baselineStartedAt: 0, viewOnly: true }),
    );
    render(tree(<FlowDashboardClaim session={{ id: sid } as DashboardSession} />));
    const msg = await screen.findByTestId("flow-slot-message");
    await vi.waitFor(() => expect(msg.getAttribute("data-tone")).toBe("error"));
    expect(msg.textContent).toContain("ask the agent to open it again");
    expect(q("flow-idle-close")).toBeTruthy();
    expect(f.mock.calls.some(([u]) => String(u).includes("/api/pi-resource-file"))).toBe(false);
  });

  it("catalog attachment: Run and Edit… present, no AUTO, no view-only label", async () => {
    const sid = `hdr-S-${++n}`;
    publishCatalog(sid, [entry("ship-it")]);
    act(() => setAttachment(sid, { id: "c1", name: "ship-it", source: "/p/ship-it/flow.yaml", baselineStartedAt: 0 }));
    render(tree(<FlowDashboardClaim session={{ id: sid } as DashboardSession} />));
    await screen.findByTestId("flow-header-actions-idle");
    expect(q("flow-idle-run")).toBeTruthy();
    expect(auto()).toBeNull();
    expect(document.querySelector("button[aria-pressed]")).toBeNull();
    expect(q("flow-header-edit-button")).toBeTruthy();
    expect(q("flow-view-only-label")).toBeNull();
  });
});

/** E39: header Abort dispatches plugin_action. See change: update-flows-plugin (D2).
 *  AUTO is gone (X7). See change: adopt-flow-parent-mailbox (D8). */
describe("header Abort dispatch, no AUTO (E39, X7)", () => {
  it("sends flow.abort; no AUTO toggle; no flow_control / flow_management", () => {
    const sid = `hdr-S-${++n}`;
    const send = vi.fn();
    publishSessionEvents(sid, [
      { ...started("batch:apply", 10, 2), data: { ...started("batch:apply", 10, 2).data, autonomousMode: true } },
    ]);
    render(tree(<FlowDashboardClaim session={{ id: sid } as DashboardSession} />, send));
    expect(document.querySelector("button[aria-pressed]")).toBeNull();
    expect(screen.queryByTitle("Toggle autonomous mode")).toBeNull();
    fireEvent.click(screen.getByTitle("Abort flow"));
    const sent = send.mock.calls.map(([m]) => m as Record<string, unknown>);
    expect(sent.filter((m) => m.type === "plugin_action" && String(m.action).startsWith("flow.") && m.action !== "flow.request-catalog")).toEqual([
      { type: "plugin_action", pluginId: "flows", sessionId: sid, action: "flow.abort" },
    ]);
    expect(sent.some((m) => m.type === "flow_control" || m.type === "flow_management")).toBe(false);
  });

  it("no Abort button when no flow is active", () => {
    const sid = `hdr-S-${++n}`;
    render(tree(<FlowDashboardClaim session={{ id: sid } as DashboardSession} />));
    expect(screen.queryByTitle("Abort flow")).toBeNull();
  });
});

/** T9: Dismiss names the shown run so the bridge can persist it.
 *  See change: persist-flow-run-close (D3, D4). */
describe("summary Dismiss sends the run's runId (T9)", () => {
  const dismissals = (send: ReturnType<typeof vi.fn>) =>
    send.mock.calls.map(([m]) => m as Record<string, unknown>).filter((m) => m.action === "flow.dismiss-summary");
  const runEvents = () => {
    const s = started("batch:apply", 10, 1);
    const c = completed("batch:apply", 20, "aborted");
    return [{ ...s, data: { ...s.data, runId: "r1" } }, { ...c, data: { ...c.data, runId: "r1" } }];
  };

  it("FlowDashboardClaim summary header", () => {
    const sid = `hdr-S-${++n}`;
    const send = vi.fn();
    publishSessionEvents(sid, runEvents());
    render(tree(<FlowDashboardClaim session={{ id: sid } as DashboardSession} />, send));
    fireEvent.click(screen.getByRole("button", { name: /Dismiss/ }));
    expect(dismissals(send)).toEqual([
      { type: "plugin_action", pluginId: "flows", sessionId: sid, action: "flow.dismiss-summary", payload: { runId: "r1" } },
    ]);
  });

  it("FlowDashboardClaim on a completed flow renders summary mode (the FlowSummaryClaim shell is gone)", () => {
    const sid = `hdr-S-${++n}`;
    const send = vi.fn();
    publishSessionEvents(sid, runEvents());
    render(tree(<FlowDashboardClaim session={{ id: sid } as DashboardSession} />, send));
    expect(screen.getByTestId("flow-dashboard").getAttribute("data-flow-mode")).toBe("summary");
    fireEvent.click(screen.getByRole("button", { name: /Dismiss/ }));
    expect(dismissals(send)).toEqual([
      { type: "plugin_action", pluginId: "flows", sessionId: sid, action: "flow.dismiss-summary", payload: { runId: "r1" } },
    ]);
  });

  // X1: a dismissed run stays gone after replay — summary mode never mounts.
  // See change: unify-flow-rendering (test-plan X1).
  it("X1: a run dismissed via flow-run-close renders nothing after replay", () => {
    const sid = `hdr-S-${++n}`;
    publishSessionEvents(sid, [...runEvents(), { ...completed("batch:apply", 30), eventType: "flow_summary_dismissed", data: { runId: "r1" } }]);
    const { container } = render(tree(<FlowDashboardClaim session={{ id: sid } as DashboardSession} />));
    expect(container.innerHTML).toBe("");
    expect(screen.queryByTestId("flow-dashboard")).toBeNull();
  });
});

/** F6: collapsing the completed panel unmounts the body; header actions and
 *  Dismiss stay. See change: unify-flow-rendering (test-plan F6). */
describe("completed panel collapses to its header (F6)", () => {
  it("collapse hides cards, Summaries and the scroll box; Run again / Open / Edit + Dismiss stay", async () => {
    const sid = `hdr-S-${++n}`;
    publishCatalog(sid, [entry("batch:apply")]);
    localStorage.setItem(flowCollapseKey("summary", sid), "false");
    localStorage.setItem(flowCollapseKey("cards", sid), "false");
    const s = started("batch:apply", 10, 2);
    publishSessionEvents(sid, [
      s,
      { ...s, eventType: "flow_agent_complete", data: { agentName: "a0", stepId: "s0", result: { success: true, summary: "S0" } } },
      completed("batch:apply", 20),
    ]);
    render(tree(<FlowDashboardClaim session={{ id: sid } as DashboardSession} />));
    expect(q("flow-summary-scrollbox")).not.toBeNull();
    expect(q("flow-summaries")).not.toBeNull();
    expect(q("flow-agent-cards-section")).not.toBeNull();
    fireEvent.click(screen.getByTestId("flow-summary-panel-toggle"));
    expect(screen.getByTestId("flow-summary-panel-toggle").getAttribute("aria-expanded")).toBe("false");
    expect(screen.queryAllByTestId("agent-card")).toHaveLength(0);
    expect(q("flow-summaries")).toBeNull();
    expect(q("flow-summary-scrollbox")).toBeNull();
    expect(document.querySelector("[data-node]")).toBeNull();
    await screen.findByTestId("flow-header-run-again");
    expect(q("flow-header-open")).not.toBeNull();
    expect(q("flow-header-edit-button")).not.toBeNull();
    expect(screen.getByRole("button", { name: /Dismiss/ })).toBeTruthy();
  });
});

// ── Parent-mailbox questions in the panel and the FLOWS badge ──────────────
// See change: adopt-flow-parent-mailbox (D5, D6; test-plan E28, P1, F8–F13, X2).
describe("parent-mailbox questions: panel and badge", () => {
  const NOW = 1_800_000_000_000;
  const MIN = 60_000;
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date", "setInterval", "clearInterval", "setTimeout", "clearTimeout"] });
    vi.setSystemTime(NOW);
  });
  afterEach(() => vi.useRealTimers());

  const asking = (id: string, stepId: string, extra: Record<string, unknown> = {}) =>
    ev("flow_question", 12, { question_id: id, stepId, question: `Q ${id}?`, options: ["a", "b"], expiresAt: NOW + 58 * MIN, ...extra });
  const runOn = (stepIds: string[]) => stepIds.map((s) => ev("flow_agent_started", 11, { agentName: s.replace("s", "a"), stepId: s }));
  /** A running flow `ship` with `steps` steps, `running` of them started, plus question events. */
  function seed(sid: string, steps: number, running: string[], questions: ReturnType<typeof ev>[]) {
    publishSessionEvents(sid, [started("ship", 10, steps), ...runOn(running), ...questions]);
  }
  const header = () => screen.getByTestId("flow-dashboard").firstElementChild as HTMLElement;
  const expandPanel = (sid: string) => localStorage.setItem(flowCollapseKey("dashboard", sid), "false");
  const flowSends = (send: ReturnType<typeof vi.fn>) =>
    send.mock.calls.map(([m]) => m as Record<string, unknown>).filter((m) => m.action === "flow.ask-session");

  it("E28/F10: the Agent cards line counts open questions; the panel header shows no count", () => {
    for (const ids of [["q1"], ["q1", "q2"]]) {
      cleanup();
      const sid = `hdr-S-${++n}`;
      expandPanel(sid);
      seed(sid, 2, ["s0", "s1"], ids.map((id, i) => asking(id, `s${i}`)));
      render(tree(<FlowDashboardClaim session={{ id: sid } as DashboardSession} />));
      const pill = within(screen.getByTestId("flow-agent-cards-toggle")).getByTestId("flow-question-pill");
      expect(pill.textContent).toBe(ids.length === 1 ? "1 question · 58m" : "2 questions · 58m");
      expect(within(pill).getByRole("status").textContent).toBe(ids.length === 1 ? "1 question" : "2 questions");
      expect(header().textContent).not.toMatch(/question/);
    }
  });

  it("F9: remaining time advances with no new event (one 30 s clock)", () => {
    const sid = `hdr-S-${++n}`;
    seed(sid, 1, ["s0"], [asking("q1", "s0")]);
    render(tree(<FlowDashboardClaim session={{ id: sid } as DashboardSession} />));
    const pills = () => screen.getAllByTestId("flow-question-pill").map((p) => p.textContent);
    expect(pills()).toEqual(["1 question · 58m", "1 question · 58m"]);
    act(() => vi.advanceTimersByTime(60_000));
    expect(pills()).toEqual(["1 question · 57m", "1 question · 57m"]);
  });

  it("P1/X2: one clock per panel and per badge; none without expiresAt; no time shown without it", () => {
    const count = (questions: ReturnType<typeof ev>[]) => {
      cleanup();
      const sid = `hdr-S-${++n}`;
      seed(sid, 4, ["s0", "s1", "s2", "s3"], questions);
      const before = vi.getTimerCount();
      render(
        tree(
          <>
            <FlowDashboardClaim session={{ id: sid } as DashboardSession} />
            <SessionFlowActionsClaim session={{ id: sid } as DashboardSession} />
          </>,
        ),
      );
      return vi.getTimerCount() - before;
    };
    const base = count([]);
    const withExpiry = count(["s0", "s1", "s2", "s3"].map((s, i) => asking(`q${i}`, s)));
    expect(withExpiry - base).toBeLessThanOrEqual(2);
    expect(withExpiry - base).toBeGreaterThan(0);
    const noExpiry = count(["s0", "s1", "s2", "s3"].map((s, i) => asking(`q${i}`, s, { expiresAt: undefined })));
    expect(noExpiry - base).toBe(0);
    for (const p of screen.getAllByTestId("flow-question-pill")) expect(p.textContent).toBe("4 questions");
    expect(screen.queryByTestId("flow-badge-remaining")).toBeNull();
  });

  it("F11: waiting swaps the spinner for a static ?; mixed keeps the spinner and counts", () => {
    const sid = `hdr-S-${++n}`;
    seed(sid, 1, ["s0"], [asking("q1", "s0")]);
    render(tree(<FlowDashboardClaim session={{ id: sid } as DashboardSession} />));
    expect(header().querySelector(".animate-spin")).toBeNull();
    expect(within(header()).getByTestId("flow-waiting-icon")).toBeTruthy();
    expect(within(header()).getByTestId("flow-waiting-text").textContent).toBe("· waiting for answer");
    cleanup();
    const sid2 = `hdr-S-${++n}`;
    seed(sid2, 2, ["s0", "s1"], [asking("q1", "s0")]);
    render(tree(<FlowDashboardClaim session={{ id: sid2 } as DashboardSession} />));
    expect(header().querySelector(".animate-spin")).not.toBeNull();
    expect(within(header()).getByTestId("flow-waiting-text").textContent).toBe("· 1 waiting for answer");
  });

  it("F8: the collapsed header's Ask session sends only unsent ids, then disables", () => {
    const sid = `hdr-S-${++n}`;
    const send = vi.fn();
    seed(sid, 3, ["s0", "s1", "s2"], [asking("q1", "s0"), asking("q2", "s1"), asking("q3", "s2")]);
    render(tree(<FlowDashboardClaim session={{ id: sid } as DashboardSession} />, send));
    // q1 sent (confirmed), q2 pending (clicked, no result yet).
    const pre = vi.fn();
    act(() => askSession(sid, ["q1", "q2"], pre));
    const reqOf = (fn: ReturnType<typeof vi.fn>, qid: string) =>
      (fn.mock.calls.map(([m]) => (m as { payload: { questionId: string; requestId: string } }).payload).find((p) => p.questionId === qid) as {
        requestId: string;
      }).requestId;
    act(() => handleAskResult(sid, { requestId: reqOf(pre, "q1"), posted: ["q1"] }));
    const btn = within(header()).getByTestId("flow-header-ask-session") as HTMLButtonElement;
    expect(btn.disabled).toBe(false);
    fireEvent.click(btn);
    expect(flowSends(send).map((m) => (m.payload as { questionId: string }).questionId)).toEqual(["q3"]);
    act(() => {
      handleAskResult(sid, { requestId: reqOf(pre, "q2"), posted: ["q2"] });
      handleAskResult(sid, { requestId: reqOf(send, "q3"), posted: ["q3"] });
    });
    expect((within(header()).getByTestId("flow-header-ask-session") as HTMLButtonElement).disabled).toBe(true);
  });

  it("F12: the phone collapsed bar reads waiting and shows the pill", () => {
    mobile.value = true;
    const sid = `hdr-S-${++n}`;
    seed(sid, 1, ["s0"], [asking("q1", "s0")]);
    render(tree(<FlowDashboardClaim session={{ id: sid } as DashboardSession} />));
    const bar = screen.getByText(/tap to expand/).parentElement as HTMLElement;
    expect(bar.textContent).toContain("waiting for answer");
    expect(within(bar).getByTestId("flow-question-pill").textContent).toBe("1 question · 58m");
  });

  it("F13: FLOWS badge — running, waiting (Ask session before Abort), mixed", () => {
    const badge = (running: string[], questions: ReturnType<typeof ev>[]) => {
      cleanup();
      const sid = `hdr-S-${++n}`;
      publishSessionEvents(sid, [started("ship-feature", 10, 4), ev("flow_agent_complete", 11, { agentName: "a3", stepId: "s3", result: { success: true } }), ...runOn(running), ...questions]);
      const { container } = render(tree(<SessionFlowActionsClaim session={{ id: sid } as DashboardSession} />));
      return container;
    };
    // (a) running, no question
    let c = badge(["s0"], []);
    expect(c.querySelector(".animate-spin")).not.toBeNull();
    expect(c.textContent).toContain("1/4 agents");
    expect(screen.queryByTestId("flow-badge-ask-session")).toBeNull();
    expect(screen.getByTitle("Abort running flow")).toBeTruthy();
    // (b) waiting, 58 min
    c = badge(["s0"], [asking("q1", "s0")]);
    expect(c.querySelector(".animate-spin")).toBeNull();
    expect(c.textContent).toContain("ship-feature · waiting");
    expect(screen.getByTestId("flow-badge-remaining").textContent).toBe("58m");
    const buttons = Array.from(c.querySelectorAll("button"));
    const ask = screen.getByTestId("flow-badge-ask-session");
    expect(buttons.indexOf(ask as HTMLButtonElement)).toBeLessThan(buttons.indexOf(screen.getByTitle("Abort running flow") as HTMLButtonElement));
    // (c) mixed 1/4
    c = badge(["s0", "s1"], [asking("q1", "s0")]);
    expect(c.querySelector(".animate-spin")).not.toBeNull();
    expect(c.textContent).toContain("1/4 agents");
    expect(screen.getByTestId("flow-badge-waiting-count").textContent).toBe("1");
    expect(screen.getByTestId("flow-badge-ask-session")).toBeTruthy();
    expect(screen.getByTitle("Abort running flow")).toBeTruthy();
  });
});

/** Abort also closes the running slot run by runId (E27–E29, X4).
 *  See change: fix-flow-reattach-per-run-state (D6). */
describe("header Abort closes the displayed running run (E27–E29, X4)", () => {
  const withRun = <T extends { data: Record<string, unknown> }>(e: T, runId: string): T => ({ ...e, data: { ...e.data, runId } });
  const flowSends = (send: ReturnType<typeof vi.fn>) =>
    send.mock.calls
      .map(([m]) => m as Record<string, unknown>)
      .filter((m) => m.action === "flow.abort" || m.action === "flow.dismiss-summary");
  const abortMsg = (sid: string) => ({ type: "plugin_action", pluginId: "flows", sessionId: sid, action: "flow.abort" });

  it("E27: a running, displayed slot run with a runId sends flow.abort then its dismiss", () => {
    const sid = `hdr-S-${++n}`;
    const send = vi.fn();
    publishSessionEvents(sid, [withRun(started("alpha", 10, 2), "r9")]);
    render(tree(<FlowDashboardClaim session={{ id: sid } as DashboardSession} />, send));
    fireEvent.click(screen.getByTitle("Abort flow"));
    expect(flowSends(send)).toEqual([
      abortMsg(sid),
      { type: "plugin_action", pluginId: "flows", sessionId: sid, action: "flow.dismiss-summary", payload: { runId: "r9" } },
    ]);
  });

  it("E28: with another flow's tab selected, Abort sends only flow.abort", () => {
    const sid = `hdr-S-${++n}`;
    const send = vi.fn();
    localStorage.setItem(flowCollapseKey("dashboard", sid), "false");
    publishSessionEvents(sid, [
      withRun(started("beta", 5, 1), "r1"),
      withRun(completed("beta", 6), "r1"),
      withRun(started("alpha", 10, 2), "r9"),
    ]);
    render(tree(<FlowDashboardClaim session={{ id: sid } as DashboardSession} />, send));
    fireEvent.click(screen.getAllByRole("button", { name: "beta" })[0]);
    fireEvent.click(screen.getByTitle("Abort flow"));
    expect(flowSends(send)).toEqual([abortMsg(sid)]);
  });

  it("E29: a running slot run without a runId sends only flow.abort", () => {
    const sid = `hdr-S-${++n}`;
    const send = vi.fn();
    publishSessionEvents(sid, [started("alpha", 10, 2)]);
    render(tree(<FlowDashboardClaim session={{ id: sid } as DashboardSession} />, send));
    fireEvent.click(screen.getByTitle("Abort flow"));
    expect(flowSends(send)).toEqual([abortMsg(sid)]);
  });

  it("X4: a rejected dismiss send is handled; flow.abort went out and the run stays shown", async () => {
    const sid = `hdr-S-${++n}`;
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    const send = vi.fn((m: unknown) =>
      (m as { action?: unknown }).action === "flow.dismiss-summary" ? Promise.reject(new Error("bridge down")) : undefined,
    );
    publishSessionEvents(sid, [withRun(started("alpha", 10, 2), "r9")]);
    render(tree(<FlowDashboardClaim session={{ id: sid } as DashboardSession} />, send));
    fireEvent.click(screen.getByTitle("Abort flow"));
    await vi.waitFor(() => expect(err).toHaveBeenCalled());
    expect(flowSends(send)[0]).toEqual(abortMsg(sid));
    expect(screen.getByTestId("flow-dashboard")).toBeTruthy();
    err.mockRestore();
  });
});
