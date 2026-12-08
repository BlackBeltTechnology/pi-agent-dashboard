/**
 * AgentControl `tool-renderer` claim: rows scoped to the named agents, ordering, the
 * running cap, the header summary, queued counting, id resolution, the plain-text
 * fallback and "Stop all running".
 *
 * See change: background-subagent-ux (test-plan #E1–#E8, #F11, #F12; D5).
 * See change: fix-background-subagent-ux-regressions (test-plan #E1–#E6, #O1–#O4; D2, D2b).
 * See change: add-designed-subagent-cards (roster rows; test-plan #E1–#E19, #F2, #X3).
 */
import { cleanup, fireEvent } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SubagentState } from "../types.js";
import type { CardView } from "./card-test-harness.js";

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
const { renderCard } = await import("./card-test-harness.js");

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

interface ControlOpts {
  sessionId?: string;
  startedAt?: number;
  real?: boolean;
}
function renderControl(toolInput: Rec, toolDetails: Rec | undefined, result = "raw tool text", status = "complete", opts: ControlOpts = {}) {
  return renderCard(controlElement(toolInput, toolDetails, result, status, opts), opts.real);
}
function controlElement(toolInput: Rec, toolDetails: Rec | undefined, result = "raw tool text", status = "complete", opts: ControlOpts = {}) {
  const sid = opts.sessionId ?? "s1";
  return (
    <AgentControlRenderer
      toolName="AgentControl"
      toolInput={toolInput}
      toolDetails={toolDetails}
      result={result}
      sessionId={sid}
      pluginContext={{} as never}
      status={status as never}
      context={{ sessionId: sid }}
      startedAt={opts.startedAt}
    />
  );
}
type View = CardView;
const titles = (v: View) => v.queryAllByTestId("roster-row-title").map((e) => e.textContent);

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
    expect(v.getAllByTestId("roster-row").filter((r) => r.getAttribute("data-state") === "running")).toHaveLength(shown);
    expect(v.getAllByTestId("roster-row").filter((r) => r.getAttribute("data-state") === "asking")).toHaveLength(1);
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
    const lines = v.getAllByTestId("roster-outcome").map((e) => e.textContent);
    expect(lines).toEqual(expect.arrayContaining(["Wrote FAQ", "529 overloaded"]));
  });

  it("orders asking → finished in result → running in listed order → older finished (#O3)", () => {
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
    expect(titles(v)).toEqual(["Ask", "Fresh", "R1", "R2", "Older"]);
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
    expect(v.getAllByTestId("roster-pill").map((e) => e.textContent)).toContain("✖Not found");
  });

  it.each([
    ["wait without agents", { action: "wait" }, { counts: {} }],
    ["list without agents", { action: "list" }, { counts: {} }],
  ])("falls back to the plain tool text: %s (#E7)", (_l, input, details) => {
    const v = renderControl(input, details, "line one\nline two");
    expect(v.getByTestId("agent-control-plain").textContent).toBe("line one\nline two");
    expect(v.queryAllByTestId("roster-row")).toHaveLength(0);
  });

  it("an empty messages page is stated, never a roster (#E7)", () => {
    const v = renderControl({ action: "messages", id: "bg-a" }, { id: "bg-a", entries: [] }, "line one\nline two");
    expect(v.getByTestId("agent-control-messages-empty").textContent).toBe("No entries");
    expect(v.queryAllByTestId("roster-row")).toHaveLength(0);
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
    expect(v.getAllByTestId("roster-row")).toHaveLength(22);
    expect(v.queryByTestId("agent-control-more")).toBeNull();
  });
});

describe("wait progress rows (blocking wait)", () => {
  const stateOf = (v: View) => v.getAllByTestId("roster-row").map((r) => r.getAttribute("data-state"));

  it("resolves a linked bg id to its running subagent (#E1)", () => {
    setMap(asSub("A", "spike", "running", { backgroundId: "bg-cd0b64" }));
    const v = renderControl({ action: "wait", ids: ["bg-cd0b64"] }, { progress: ["bg-cd0b64"] }, "Waiting…", "running");
    expect(titles(v)).toEqual(["spike"]);
    expect(stateOf(v)).toEqual(["running"]);
  });

  it("reads an unresolved id from its progress line (#E2)", () => {
    const v = renderControl(
      { action: "wait", ids: ["bg-cd0b64"] },
      { progress: ["bg-cd0b64"] },
      "bg-cd0b64: running (spike — Tool spike @free) run 1 turn 4",
      "running",
    );
    expect(titles(v)).toEqual(["spike"]);
    expect(stateOf(v)).toEqual(["running"]);
  });

  it("renders an id without a line as running (#E3)", () => {
    const v = renderControl({ action: "wait", ids: ["bg-zz"] }, { progress: ["bg-zz"] }, "Waiting…", "running");
    expect(titles(v)).toEqual(["bg-zz"]);
    expect(stateOf(v)).toEqual(["running"]);
  });

  it("counts a queued line without a row (#E4)", () => {
    const v = renderControl({ action: "wait", ids: ["bg-q1"] }, { progress: ["bg-q1"] }, "bg-q1: queued (Run — task) queued #2", "running");
    expect(v.queryAllByTestId("roster-row")).toHaveLength(0);
    expect(v.getByTestId("agent-control-summary").textContent).toBe("1 queued");
  });

  it("renders an unknown status word as running (#E5)", () => {
    const v = renderControl({ action: "wait", ids: ["bg-n1"] }, { progress: ["bg-n1"] }, "bg-n1: paused (Run — task) run 1", "running");
    expect(stateOf(v)).toEqual(["running"]);
  });

  it("an ended wait without final details shows the id as Unknown, never Stopped (#E6)", () => {
    const v = renderControl({ action: "wait", ids: ["bg-zz"] }, { progress: ["bg-zz"] }, "Waiting…", "error");
    expect(titles(v)).toEqual(["bg-zz"]);
    expect(stateOf(v)).toEqual(["unknown"]);
  });
});

describe("stable row order", () => {
  const listed = { agents: [record("bg-r1", "r1", "R1", "running"), record("bg-r2", "r2", "R2", "running")], entries: [] as Rec[] };

  it("a frame never reorders rows (#O1)", () => {
    setMap(asSub("r1", "R1", "running", { lastFrameAt: 10 }), asSub("r2", "R2", "running", { lastFrameAt: 20 }));
    const v = renderControl({ action: "wait" }, listed);
    expect(titles(v)).toEqual(["R1", "R2"]);
    setMap(asSub("r1", "R1", "running", { lastFrameAt: 30 }), asSub("r2", "R2", "running", { lastFrameAt: 20 }));
    v.rerender(controlElement({ action: "wait" }, { ...listed }));
    expect(titles(v)).toEqual(["R1", "R2"]);
  });

  it("a state change moves the row, and moves it back (#O2)", () => {
    setMap(asSub("r1", "R1", "running", { lastFrameAt: 10 }), asSub("r2", "R2", "running", { lastFrameAt: 5, asking: { questionId: "q1" } }));
    const v = renderControl({ action: "wait" }, listed);
    expect(titles(v)).toEqual(["R2", "R1"]);
    setMap(asSub("r1", "R1", "running", { lastFrameAt: 10 }), asSub("r2", "R2", "running", { lastFrameAt: 40 }));
    v.rerender(controlElement({ action: "wait" }, { ...listed }));
    expect(titles(v)).toEqual(["R1", "R2"]);
  });

  it("an agent finishing during the wait moves when the result lists it (#O4)", () => {
    setMap(asSub("r1", "R1", "completed", { lastFrameAt: 10 }), asSub("r2", "R2", "running", { lastFrameAt: 20 }));
    const v = renderControl({ action: "wait" }, listed);
    expect(titles(v)).toEqual(["R2", "R1"]);
    v.rerender(controlElement({ action: "wait" }, { ...listed, entries: [{ seq: 1, id: "bg-r1", kind: "done", text: "ok", run: 1 }] }));
    expect(titles(v)).toEqual(["R1", "R2"]);
  });
});

// See change: dock-background-roster-rows (test-plan #E9; D3).
describe("Open disabled reason (#E9)", () => {
  it("a stated reason wins over openAgentId; a chat row without its agent keeps Not loaded in this view", async () => {
    const { RosterRow } = await import("../RosterRow.js");
    setMap(asSub("a1", "Explore", "running"));
    const row = renderCard(
      <RosterRow
        sessionId="s1"
        view={{ key: "a1", title: "Explore", state: "queued", openAgentId: "a1", openDisabledReason: "Waiting for a slot" }}
        compact
      />,
    );
    const first = row.getByTestId("roster-open-disabled") as HTMLButtonElement;
    expect(first.disabled).toBe(true);
    expect(first.title).toBe("Waiting for a slot");
    expect(first.getAttribute("aria-label")).toBe("Open subagent Explore: Waiting for a slot");
    expect(row.queryByTestId("roster-open")).toBeNull();
    row.unmount();
    const card = renderControl({ action: "wait" }, { agents: [record("bg-gone", "gone", "Gone", "running")] });
    const second = card.getByTestId("roster-open-disabled") as HTMLButtonElement;
    expect(second.disabled).toBe(true);
    expect(second.title).toBe("Not loaded in this view");
  });
});
