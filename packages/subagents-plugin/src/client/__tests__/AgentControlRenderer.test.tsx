/**
 * AgentControl `tool-renderer` claim: rows scoped to the named agents, ordering, the
 * running cap, the header summary, queued counting, id resolution, the plain-text
 * fallback and "Stop all running".
 *
 * See change: background-subagent-ux (test-plan #E1–#E8, #F11, #F12; D5).
 */
import { cleanup, fireEvent, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SubagentState } from "../types.js";

let subagents: ReadonlyMap<string, SubagentState> = new Map();
const stopSpy = vi.fn(async () => {});

vi.mock("@blackbelt-technology/dashboard-plugin-runtime", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@blackbelt-technology/dashboard-plugin-runtime")>()),
  useSessionPluginState: () => subagents,
}));
vi.mock("../subagentStop.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../subagentStop.js")>()),
  requestSubagentStop: (...args: unknown[]) => stopSpy(...(args as [])),
}));

const { AgentControlRenderer } = await import("../AgentControlRenderer.js");

type Rec = Record<string, unknown>;
const record = (id: string, agentId: string, type: string, status: string, extra: Rec = {}): Rec => ({
  id,
  agentId,
  status,
  subagent_type: type,
  description: `${type} task`,
  run: 1,
  ...extra,
});
const asSub = (agentId: string, type: string, status: SubagentState["status"], extra: Rec = {}): SubagentState =>
  ({ id: agentId, type, displayName: type, description: `${type} task`, status, background: true, stoppable: true, ...extra }) as SubagentState;
const setMap = (...subs: SubagentState[]) => {
  subagents = new Map(subs.map((s) => [s.id, s]));
};

function renderControl(toolInput: Rec, toolDetails: Rec | undefined, result = "raw tool text") {
  return render(
    <AgentControlRenderer
      toolName="AgentControl"
      toolInput={toolInput}
      toolDetails={toolDetails}
      result={result}
      sessionId="s1"
      pluginContext={{} as never}
      status="complete"
      context={{ sessionId: "s1" }}
    />,
  );
}
const titles = (v: ReturnType<typeof render>) => v.queryAllByTestId("composer-dock-row-title").map((e) => e.textContent);

beforeEach(() => {
  subagents = new Map();
  stopSpy.mockClear();
});
afterEach(() => cleanup());

const running = (n: number, from = 0) =>
  Array.from({ length: n }, (_, i) => record(`bg-r${i + from}`, `r${i + from}`, `Run${i + from}`, "running"));

describe("AgentControl rows", () => {
  it("shows only the named agents (#E1)", () => {
    const v = renderControl(
      { action: "wait", ids: ["bg-a", "bg-d"] },
      {
        agents: [
          record("bg-a", "a", "Audit", "running", { asking: '⏸asking q1 "Ok?" (1s) → AgentControl(reply bg-a q1)' }),
          record("bg-d", "d", "DocScribe", "completed", { result: "done" }),
          record("bg-e", "e", "Explore", "running"),
        ],
        entries: [],
      },
    );
    expect(titles(v)).toEqual(["Audit", "DocScribe"]);
  });

  it.each([
    [5, 5, null],
    [6, 5, "1 more running"],
    [22, 5, "17 more running"],
  ])("caps running rows: %i running → %i rows (#E2)", (n, shown, more) => {
    const ask = record("bg-ask", "ask", "Asker", "running", { asking: '⏸asking q1 "Q?" (1s)' });
    const v = renderControl({ action: "wait" }, { agents: [ask, ...running(n)] });
    expect(v.getAllByTestId("background-agent-row").filter((r) => r.getAttribute("data-state") === "running")).toHaveLength(shown);
    expect(v.getAllByTestId("background-agent-row").filter((r) => r.getAttribute("data-state") === "asking")).toHaveLength(1);
    expect(v.queryByTestId("agent-control-more")?.textContent?.replace("Show all", "") ?? null).toBe(more);
  });

  it("shows the summary only above 3 agents (#E3)", () => {
    const three = renderControl({ action: "wait" }, { agents: running(3) });
    expect(three.queryByTestId("agent-control-summary")).toBeNull();
    three.unmount();
    const four = renderControl({ action: "wait" }, { agents: running(4) });
    expect(four.getByTestId("agent-control-summary").textContent).toBe("4 running");
  });

  it("counts queued agents in the header without rows (#E4)", () => {
    const v = renderControl(
      { action: "wait" },
      { agents: [...running(2), record("bg-q1", "q1", "Q1", "queued"), record("bg-q2", "q2", "Q2", "queued")] },
    );
    expect(titles(v)).toEqual(["Run0", "Run1"]);
    expect(v.getByTestId("agent-control-summary").textContent).toContain("2 queued");
  });

  it("counts queued agents even at 3 or fewer listed", () => {
    const v = renderControl({ action: "wait" }, { agents: [record("bg-q1", "q1", "Q1", "queued"), record("bg-q2", "q2", "Q2", "queued")] });
    expect(v.getByTestId("agent-control-summary").textContent).toBe("2 queued");
  });

  it("fills a finished row's line from the record when plugin state has none", () => {
    setMap(asSub("d", "DocScribe", "completed"), asSub("f", "Explore", "failed"));
    const v = renderControl(
      { action: "wait" },
      { agents: [record("bg-d", "d", "DocScribe", "completed", { result: "Wrote FAQ" }), record("bg-f", "f", "Explore", "error", { error: "529 overloaded" })] },
    );
    const lines = v.getAllByTestId("background-agent-row-latest").map((e) => e.textContent);
    expect(lines).toEqual(expect.arrayContaining(["Wrote FAQ", "529 overloaded"]));
  });

  it("orders asking → finished in result → running by newest frame → older finished (#E5)", () => {
    setMap(
      asSub("old", "Older", "completed", { result: "old" }),
      asSub("r1", "R1", "running", { lastFrameAt: 10 }),
      asSub("r2", "R2", "running", { lastFrameAt: 20 }),
      asSub("ask", "Ask", "running", { asking: { questionId: "q1" } }),
      asSub("new", "Fresh", "completed", { result: "new" }),
    );
    const v = renderControl(
      { action: "wait" },
      {
        agents: [
          record("bg-old", "old", "Older", "completed"),
          record("bg-r1", "r1", "R1", "running"),
          record("bg-r2", "r2", "R2", "running"),
          record("bg-ask", "ask", "Ask", "running"),
          record("bg-new", "new", "Fresh", "completed"),
        ],
        entries: [{ seq: 1, id: "bg-new", kind: "done", text: "new", run: 1 }],
      },
    );
    expect(titles(v)).toEqual(["Ask", "Fresh", "R2", "R1", "Older"]);
  });

  it("resolves ids through details.agents, then backgroundId; unresolved → minimal row (#E6)", () => {
    setMap(asSub("a", "Audit", "running"), asSub("d", "DocScribe", "running", { backgroundId: "bg-d" }));
    const v = renderControl(
      { action: "steer", ids: ["bg-a", "bg-d", "bg-zzz"] },
      {
        agents: [record("bg-a", "a", "Audit", "running")],
        results: [
          { id: "bg-a", result: "ok" },
          { id: "bg-d", result: "ok" },
          { id: "bg-zzz", result: "not_found" },
        ],
      },
    );
    expect(titles(v)).toEqual(expect.arrayContaining(["Audit", "DocScribe", "bg-zzz"]));
    expect(v.getByText("not_found")).toBeTruthy();
  });

  it.each([
    ["messages", { action: "messages", id: "bg-a" }, { id: "bg-a", entries: [] }],
    ["wait without agents", { action: "wait" }, { counts: {} }],
  ])("falls back to the plain tool text: %s (#E7)", (_l, input, details) => {
    const v = renderControl(input, details, "line one\nline two");
    expect(v.getByTestId("agent-control-plain").textContent).toBe("line one\nline two");
    expect(v.queryAllByTestId("background-agent-row")).toHaveLength(0);
  });
});

describe("Stop all running", () => {
  it("shows only with 2 or more running listed (#E8)", () => {
    setMap(asSub("r0", "Run0", "running"), asSub("r1", "Run1", "running"));
    const one = renderControl({ action: "wait" }, { agents: running(1) });
    expect(one.queryByRole("button", { name: "Stop all running" })).toBeNull();
    one.unmount();
    const two = renderControl({ action: "wait" }, { agents: running(2) });
    expect(two.getByRole("button", { name: "Stop all running" })).toBeTruthy();
  });

  it("confirms inline before stopping each running agent (#F12)", () => {
    setMap(
      asSub("r0", "Run0", "running"),
      asSub("r1", "Run1", "running"),
      asSub("r2", "Run2", "running"),
      asSub("ask", "Ask", "running", { asking: { questionId: "q" } }),
      asSub("done", "Done", "completed"),
    );
    const v = renderControl(
      { action: "wait" },
      { agents: [...running(3), record("bg-ask", "ask", "Ask", "running"), record("bg-done", "done", "Done", "completed")] },
    );
    fireEvent.click(v.getByRole("button", { name: "Stop all running" }));
    expect(v.getByText("Stop 3 running?")).toBeTruthy();
    fireEvent.click(v.getByRole("button", { name: "Cancel" }));
    expect(stopSpy).not.toHaveBeenCalled();
    fireEvent.click(v.getByRole("button", { name: "Stop all running" }));
    fireEvent.click(v.getByRole("button", { name: "Stop all" }));
    expect(stopSpy).toHaveBeenCalledTimes(3);
    expect(stopSpy.mock.calls.map((c) => (c as unknown[])[1]).sort()).toEqual(["r0", "r1", "r2"]);
  });
});

describe("Show all (#F11)", () => {
  it("expands every running row in place", () => {
    const v = renderControl({ action: "wait" }, { agents: running(22) });
    fireEvent.click(v.getByRole("button", { name: "Show all" }));
    expect(v.getAllByTestId("background-agent-row")).toHaveLength(22);
    expect(v.queryByTestId("agent-control-more")).toBeNull();
  });
});
