/**
 * AgentControl card scenarios of the designed roster rows: outcome on demand, the Open
 * rule, scope match, ordering/cap, roster fallback, Stop all, action results, messages,
 * errors, the wait budget and snapshot authority.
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

// ─── add-designed-subagent-cards (test-plan #E1–#E19, #F2, #X3) ──────────────

/** A finished `wait` row with outcome `result`. */
const finishedWait = (result: string, extra: Rec = {}) =>
  renderControl({ action: "wait" }, { agents: [record("bg-d", "d", "DocScribe", "completed", { result, ...extra })] }, "t", "complete", {
    real: extra.__real === true,
  });
const toggle = (v: View) => v.queryByTestId("roster-outcome-toggle");

describe("outcome on demand (#E1–#E4)", () => {
  const lines = (n: number) => Array.from({ length: n }, (_, i) => `line ${i + 1}`).join("\n");
  it.each([
    ["6 lines", lines(6), false],
    ["419 chars", "x".repeat(419), false],
    ["420 chars", "x".repeat(420), false],
    ["7 lines", lines(7), true],
    ["421 chars", "x".repeat(421), true],
  ])("clamps over 6 lines / 420 chars: %s (#E1)", (_l, text, clamped) => {
    const v = finishedWait(text);
    if (!clamped) {
      expect(toggle(v)).toBeNull();
      expect(v.getByTestId("md").textContent).toBe(text);
      return;
    }
    expect(toggle(v)?.getAttribute("aria-expanded")).toBe("false");
    expect(toggle(v)?.textContent).toBe("Show full result");
    const preview = v.getByTestId("roster-outcome-preview").textContent ?? "";
    expect(preview.split("\n")).toHaveLength(Math.min(6, text.split("\n").length));
    expect(v.queryByTestId("md")).toBeNull();
  });

  it("expands markdown in place and collapses back to a link-free preview (#E2)", () => {
    const review = Array.from({ length: 40 }, (_, i) => (i === 19 ? "- see [the spec](https://example.com/spec)" : `- point ${i + 1}`)).join("\n");
    const v = renderControl({ action: "wait" }, { agents: [record("bg-d", "d", "DocScribe", "completed", { result: review })] }, "t", "complete", {
      real: true,
    });
    const outcome = () => v.getByTestId("roster-outcome");
    expect(outcome().querySelector("a")).toBeNull();
    fireEvent.click(v.getByTestId("roster-outcome-toggle"));
    expect(v.getByTestId("roster-outcome-toggle").textContent).toBe("Show less");
    expect(v.getByTestId("roster-outcome-toggle").getAttribute("aria-expanded")).toBe("true");
    expect(outcome().textContent).toContain("point 40");
    expect(outcome().querySelectorAll("li").length).toBe(40);
    expect(outcome().querySelector("a")?.getAttribute("href")).toBe("https://example.com/spec");
    fireEvent.click(v.getByTestId("roster-outcome-toggle"));
    expect(v.getByTestId("roster-outcome-preview").textContent?.split("\n")).toHaveLength(6);
    expect(outcome().querySelector("a")).toBeNull();
  });

  it("neutralises unsafe markup in an expanded outcome (#E3)", () => {
    const text = `<img src=x onerror=alert(1)>\n[x](javascript:alert(1))\n${"pad\n".repeat(8)}`;
    const v = finishedWait(text, { __real: true });
    fireEvent.click(v.getByTestId("roster-outcome-toggle"));
    const outcome = v.getByTestId("roster-outcome");
    expect(outcome.querySelectorAll("[onerror]")).toHaveLength(0);
    expect(outcome.querySelectorAll('a[href^="javascript:"]')).toHaveLength(0);
  });

  it("flags an outcome the store cut (#E4)", () => {
    const v = finishedWait("head of result\n…[1200 chars hidden]…\ntail of result");
    expect(v.getByTestId("roster-outcome-cut").textContent).toBe("Cut in transit");
  });
});

describe("Open rule (#E5–#E7)", () => {
  const openHref = (v: View) => v.queryByTestId("roster-open")?.getAttribute("href") ?? null;
  const disabledTitle = (v: View) => v.queryByTestId("roster-open-disabled")?.getAttribute("title") ?? null;
  const row = (r: Rec) => renderControl({ action: "wait" }, { agents: [r] });
  const done = (id: string, agentId?: string) => ({ id, ...(agentId ? { agentId } : {}), status: "completed", subagent_type: "T", result: "ok" });

  it.each([
    ["a: agentId in state, no other carrier", [asSub("X", "T", "completed")], done("bg-a1", "X"), "/session/s1/subagent/X"],
    ["b: agentId in state, another carries the bg id", [asSub("X", "T", "completed"), asSub("Y", "T", "completed", { backgroundId: "bg-a1" })], done("bg-a1", "X"), null],
    ["c: agentId missing, another carries the bg id", [asSub("Y", "T", "completed", { backgroundId: "bg-a1" })], done("bg-a1", "X"), null],
    ["d: no agentId, exactly one carrier", [asSub("Z", "T", "completed", { backgroundId: "bg-99" })], done("bg-99"), "/session/s1/subagent/Z"],
    ["e: no agentId, two carriers", [asSub("Z", "T", "completed", { backgroundId: "bg-99" }), asSub("W", "T", "completed", { backgroundId: "bg-99" })], done("bg-99"), null],
  ])("%s (#E5)", (_l, subs, r, href) => {
    setMap(...(subs as SubagentState[]));
    const v = row(r);
    expect(openHref(v)).toBe(href);
    expect(disabledTitle(v)).toBe(href ? null : "Not loaded in this view");
  });

  it("never resolves by type or display name (#E6)", () => {
    setMap(asSub("g1", "general-purpose", "running"), asSub("g2", "general-purpose", "running"));
    const v = row({ id: "bg-99", status: "completed", subagent_type: "general-purpose", result: "ok" });
    expect(titles(v)).toEqual(["general-purpose"]);
    expect(openHref(v)).toBeNull();
    expect(disabledTitle(v)).toBe("Not loaded in this view");
  });

  it("path-encodes the session and agent ids (#E7)", () => {
    setMap(asSub("x/y", "T", "completed"));
    const v = renderControl({ action: "wait" }, { agents: [done("bg-a1", "x/y")] }, "t", "complete", { sessionId: "a b/c" });
    expect(openHref(v)).toBe("/session/a%20b%2Fc/subagent/x%2Fy");
  });
});

describe("scope match (#E8, #E9)", () => {
  const agents = [record("bg-3817a3", "c6cbe8a9-4623-422b", "Impl", "completed", { result: "ok" }), record("bg-3a0000", "d0000000-1", "Other", "completed", { result: "ok" })];
  it.each([
    [["bg-3817a3"], ["Impl"]],
    [["bg-38"], ["Impl"]],
    [["c6cbe8a9"], ["Impl"]],
    [["bg-3"], []],
  ])("ids %j → %j (#E8)", (ids, expected) => {
    const v = renderControl({ action: "wait", ids }, { agents });
    expect(titles(v)).toEqual(expected);
  });

  it("unresolved ids keep their real state, never Stopped (#E9)", () => {
    const ended = renderControl({ action: "wait", ids: ["bg-zz"] }, { progress: ["bg-zz"] }, "Waiting…", "complete");
    expect(titles(ended)).toEqual(["bg-zz"]);
    expect(ended.getByTestId("roster-pill").textContent).toBe("?Unknown");
    ended.unmount();
    const cancel = renderControl({ action: "cancel", id: "bg-77aa01" }, { results: [{ id: "bg-77aa01", outcome: "not_found" }] });
    expect(titles(cancel)).toEqual(["bg-77aa01"]);
    expect(cancel.getByTestId("roster-pill").textContent).toBe("✖Not found");
    expect(cancel.container.textContent).not.toContain("Stopped");
  });
});

describe("ordering, cap and one-line running rows (#E10, #E11, #F2)", () => {
  it.each([
    [12, 5, "7 more running"],
    [5, 5, null],
    [6, 5, "1 more running"],
  ])("%i running → %i rows (#E10)", (n, shown, more) => {
    const ask = record("bg-ask", "ask", "Asker", "running", { asking: '⏸asking q1 "Q?" (1s)' });
    const fin = record("bg-fin", "fin", "Finisher", "completed", { result: "ok" });
    const v = renderControl({ action: "wait" }, { agents: [...running(n), fin, ask], entries: [{ seq: 1, id: "bg-fin", kind: "done", text: "ok", run: 1 }] });
    const t = titles(v);
    expect(t.slice(0, 2)).toEqual(["Asker", "Finisher"]);
    expect(t).toHaveLength(2 + shown);
    expect(v.queryByTestId("agent-control-more")?.textContent?.replace("Show all", "") ?? null).toBe(more);
    if (n === 12) expect(v.getByTestId("agent-control-summary").textContent).toBe("1 asking · 1 done · 12 running");
  });

  it("a running row is one line: title, id, pill, task · activity, no stats (#E11)", () => {
    const v = renderControl(
      { action: "wait" },
      { agents: [record("bg-r", "r", "Impl", "running", { activity: "reading src/a.ts", tokens: "41.2k", turns: 7 })] },
    );
    const r = v.getByTestId("roster-row");
    expect(r.getAttribute("data-compact")).toBe("true");
    expect(v.getByTestId("roster-row-detail").textContent).toBe("Impl task · reading src/a.ts");
    expect(r.textContent).toContain("bg-r");
    expect(v.queryByTestId("roster-row-stats")).toBeNull();
    expect(v.getByTestId("roster-pill").textContent).toBe("●Running");
  });

  it("a running row truncates a long title instead of overflowing the card", () => {
    const long = "Expert React developer with deep understanding of component architecture, hooks and state.";
    setMap(asSub("r", "react-expert", "running", { displayName: long, backgroundId: "bg-r" }));
    const v = renderControl({ action: "wait" }, { agents: [record("bg-r", "r", "react-expert", "running")] });
    const title = v.getByTestId("roster-row-title");
    expect(title.textContent).toBe(long);
    expect(title.getAttribute("title")).toBe(long);
    expect(title.className).toContain("truncate");
    expect(title.className).toContain("min-w-0");
    expect(title.className).not.toContain("shrink-0");
  });

  it("50 alternating frames never swap two running rows (#F2)", () => {
    const listed = { agents: [record("bg-r1", "r1", "R1", "running"), record("bg-r2", "r2", "R2", "running")] };
    setMap(asSub("r1", "R1", "running", { lastFrameAt: 1 }), asSub("r2", "R2", "running", { lastFrameAt: 1 }));
    const v = renderControl({ action: "wait" }, listed, "t", "running");
    for (let i = 0; i < 50; i++) {
      const hot = i % 2 === 0 ? "r2" : "r1";
      setMap(
        asSub("r1", "R1", "running", { lastFrameAt: hot === "r1" ? 100 + i : 1, activity: `a${i}` }),
        asSub("r2", "R2", "running", { lastFrameAt: hot === "r2" ? 100 + i : 1, activity: `b${i}` }),
      );
      v.rerender(controlElement({ action: "wait" }, { ...listed }, "t", "running"));
      expect(titles(v)).toEqual(["R1", "R2"]);
    }
  });
});

describe("roster fallback and Stop all (#E12–#E14)", () => {
  it("a store-truncated agent list renders the text with a note (#E12)", () => {
    const v = renderControl({ action: "wait" }, { agents: "[array truncated]" }, "bg-1: running …\nbg-2: running …");
    expect(v.getByTestId("agent-control-plain").textContent).toBe("bg-1: running …\nbg-2: running …");
    expect(v.getByTestId("agent-control-too-many").textContent).toBe("Too many agents to list here");
    expect(v.queryAllByTestId("roster-row")).toHaveLength(0);
  });

  it("counts and stops only resolvable running rows (#E13)", () => {
    setMap(asSub("r0", "Run0", "running"), asSub("r1", "Run1", "running"));
    const v = renderControl({ action: "wait" }, { agents: running(3) });
    fireEvent.click(v.getByRole("button", { name: "Stop all running" }));
    expect(v.getByText("Stop 2 running?")).toBeTruthy();
    fireEvent.click(v.getByRole("button", { name: "Stop all" }));
    expect(stopSpy).toHaveBeenCalledTimes(2);
    v.unmount();
    setMap(asSub("r0", "Run0", "running"));
    const two = renderControl({ action: "wait" }, { agents: running(2) });
    expect(two.queryByRole("button", { name: "Stop all running" })).toBeNull();
  });

  it("Cancel sends no stop (#E14)", () => {
    setMap(asSub("r0", "Run0", "running"), asSub("r1", "Run1", "running"));
    const v = renderControl({ action: "wait" }, { agents: running(2) });
    fireEvent.click(v.getByRole("button", { name: "Stop all running" }));
    fireEvent.click(v.getByRole("button", { name: "Cancel" }));
    expect(stopSpy).toHaveBeenCalledTimes(0);
  });
});

describe("action results, messages, errors (#E15–#E17)", () => {
  const pills = (v: View) => v.getAllByTestId("roster-pill").map((e) => e.textContent);

  it("one row per result, in order, never filtered by scope (#E15)", () => {
    const reply = renderControl(
      { action: "reply", replies: [] },
      {
        results: [
          { id: "bg-5c21e0", question_id: "q1", result: "answered" },
          { id: "bg-5c21e0", question_id: "q1", result: "not_pending" },
          { id: "bg-5c21e0", question_id: "q2", result: "answered" },
        ],
      },
    );
    expect(pills(reply)).toEqual(["✓Answered", "○Not pending", "✓Answered"]);
    expect(reply.getAllByTestId("roster-question-ref").map((e) => e.textContent)).toEqual(["q1", "q1", "q2"]);
    reply.unmount();
    const steer = renderControl({ action: "steer", id: "bg-38" }, { results: [{ id: "bg-3817a3", result: "started" }] });
    expect(titles(steer)).toEqual(["bg-3817a3"]);
    expect(pills(steer)).toEqual(["●Started"]);
    steer.unmount();
    const odd = renderControl({ action: "cancel" }, { results: [{ id: "bg-1", outcome: "weird_word" }] });
    expect(pills(odd)).toEqual(["?Unknown"]);
    expect(odd.getByTestId("roster-pill-unknown").getAttribute("title")).toBe("weird_word");
  });

  it.each([
    ["a: page with an error entry", { id: "bg-a", status: "running", from: 40, total: 212, entries: [
      { kind: "text", text: "one" }, { kind: "tool", toolName: "bash", input: { command: "ls" }, output: "x" }, { kind: "error", text: "boom" },
      { kind: "thinking", text: "hm" }, { kind: "text", text: "five" }, { kind: "text", text: "six" },
    ] }, "complete"],
    ["b: empty range", { id: "bg-a", from: 212, total: 212, entries: [] }, "complete"],
    ["c: empty transcript", { id: "bg-a", from: 0, total: 0, entries: [] }, "complete"],
    ["d: entries reduced by the store", { id: "bg-a", agentId: "A" }, "complete"],
    ["e: failed call", { id: "bg-a", status: "not_found" }, "error"],
  ])("messages %s (#E16)", (label, details, status) => {
    const v = renderControl({ action: "messages", id: "bg-a" }, details, "page text", status);
    const has = (id: string) => v.queryByTestId(id) !== null;
    switch (label[0]) {
      case "a":
        expect(v.getByTestId("agent-control-messages-header").textContent).toContain("entries 40–45 of 212");
        expect(v.getAllByTestId("entry-line")).toHaveLength(6);
        expect(v.getAllByTestId("entry-line").filter((e) => e.getAttribute("data-error") === "true")).toHaveLength(1);
        break;
      case "b":
        expect(v.getByTestId("agent-control-messages-empty").textContent).toBe("No entries in this range");
        break;
      case "c":
        expect(v.getByTestId("agent-control-messages-empty").textContent).toBe("No entries");
        break;
      case "d":
        expect(v.getByTestId("agent-control-plain").textContent).toBe("page text");
        expect(v.getByTestId("agent-control-entries-unavailable").textContent).toContain("Entries not available here");
        break;
      default:
        expect(v.getByTestId("agent-control-error").textContent).toBe("page text");
        expect([has("agent-control-plain"), has("agent-control-messages-empty"), has("agent-control-entries")]).toEqual([false, false, false]);
    }
  });

  it("a wait whose details carry mailbox entries is a roster, not an entry list (#E16 f)", () => {
    const v = renderControl({ action: "wait" }, { agents: [record("bg-d", "d", "DocScribe", "completed", { result: "ok" })], entries: [{ seq: 1, id: "bg-d", kind: "done", text: "ok", run: 1 }] });
    expect(titles(v)).toEqual(["DocScribe"]);
    expect(v.queryByTestId("agent-control-entries")).toBeNull();
  });

  it("states errors and wait outcomes (#E17)", () => {
    const err = renderControl({ action: "steer", id: "bg-1" }, { action: "steer", reason: "managed_child", id: "bg-1", owner: "teams" }, "bg-1 is managed (managed_child)", "error");
    expect(err.getByTestId("agent-control-error").textContent).toContain("bg-1 is managed");
    expect(err.getByTestId("agent-control-managed-child").textContent).toBe("Managed by another plugin; use its view.");
    err.unmount();
    const flags = (d: Rec) => {
      const v = renderControl({ action: "wait" }, { agents: running(1), ...d });
      const out = v.getAllByTestId("agent-control-footer").map((e) => e.getAttribute("data-flag"));
      v.unmount();
      return out;
    };
    expect(flags({ timedOut: true })).toEqual(["timedOut"]);
    expect(flags({ interrupted: true })).toEqual(["interrupted"]);
    expect(flags({ nothingToWait: true })).toEqual(["nothingToWait"]);
    expect(flags({ clampedTimeoutS: 600 })).toEqual(["clamped"]);
  });
});

describe("blocking wait budget (#E18)", () => {
  it.each([
    [{}, "212s of 300s"],
    [{ timeout_s: 900 }, "212s of 600s"],
    [{ timeout_s: 0 }, "212s of 300s"],
  ])("%j → %s", (input, text) => {
    const v = renderControl({ action: "wait", ids: ["bg-r0"], ...input }, { progress: ["bg-r0"] }, "Waiting…", "running", {
      startedAt: Date.now() - 212_000,
    });
    expect(v.getByTestId("agent-control-budget-text").textContent).toBe(text);
  });

  it("no bar without a start time", () => {
    const v = renderControl({ action: "wait", ids: ["bg-r0"] }, { progress: ["bg-r0"] }, "Waiting…", "running");
    expect(v.queryByTestId("agent-control-budget")).toBeNull();
  });
});

describe("snapshot authority (#E19)", () => {
  it("a replayed run-1 result keeps its own state, outcome and stats", () => {
    setMap(asSub("c6", "Impl", "running", { backgroundId: "bg-3817a3", activity: "run 2 work", tokens: { input: 1, output: 1, total: 398_700 } }));
    const v = renderControl(
      { action: "wait" },
      {
        agents: [record("bg-3817a3", "c6", "Impl", "idle", { run: 1, result: "Run 1 done", tokens: "41.2k" }), ...running(1)],
        entries: [{ seq: 1, id: "bg-3817a3", kind: "done", text: "Run 1 done", run: 1 }],
      },
    );
    const row = v.getAllByTestId("roster-row")[0];
    expect(row.getAttribute("data-state")).toBe("done");
    expect(v.getByTestId("roster-outcome").textContent).toBe("Run 1 done");
    expect(v.getByTestId("roster-row-stats").textContent).toBe("run 1 · 41.2k tokens");
    expect(row.textContent).not.toContain("run 2 work");
    expect(v.getAllByTestId("roster-open")[0].getAttribute("href")).toBe("/session/s1/subagent/c6");
  });
});

describe("unknown details (#X3)", () => {
  it.each([
    ["foo shape", { foo: 1 }],
    ["no details", undefined],
  ])("%s → plain text", (_l, details) => {
    const v = renderControl({ action: "wait" }, details as Rec | undefined, "hello");
    expect(v.getByTestId("agent-control-plain").textContent).toBe("hello");
    expect(v.queryAllByTestId("roster-row")).toHaveLength(0);
  });
});

describe("CodeRabbit round 1 regressions", () => {
  it("a finished call keeps a record's asking state when live state lacks the question", () => {
    setMap(asSub("ask", "Asker", "running"));
    const v = renderControl({ action: "wait" }, { agents: [record("bg-ask", "ask", "Asker", "running", { asking: '⏸asking q7 "Proceed?" (3s)' })] });
    expect(v.getByTestId("roster-row").getAttribute("data-state")).toBe("asking");
    expect(v.getByTestId("roster-question-text").textContent).toBe("Proceed?");
  });

  it("a progress row finished in live state shows the live outcome", () => {
    setMap(asSub("A", "spike", "completed", { backgroundId: "bg-cd0b64", result: "spike done" }));
    const v = renderControl({ action: "wait", ids: ["bg-cd0b64"] }, { progress: ["bg-cd0b64"] }, "Waiting…", "running");
    expect(v.getByTestId("roster-row").getAttribute("data-state")).toBe("done");
    expect(v.getByTestId("roster-outcome").textContent).toBe("spike done");
  });

  it("a blocking wait scoped by agent id still lists the agent's progress row", () => {
    setMap(asSub("c6cbe8a9-4623", "spike", "running", { backgroundId: "bg-cd0b64" }));
    const v = renderControl({ action: "wait", ids: ["c6cbe8a9"] }, { progress: ["bg-cd0b64"] }, "Waiting…", "running");
    expect(titles(v)).toEqual(["spike"]);
  });

  it("wait footers render with the plain-text fallback", () => {
    const v = renderControl({ action: "wait" }, { nothingToWait: true }, "Nothing to wait for.");
    expect(v.getByTestId("agent-control-plain").textContent).toBe("Nothing to wait for.");
    expect(v.getAllByTestId("agent-control-footer").map((e) => e.getAttribute("data-flag"))).toEqual(["nothingToWait"]);
  });

  it("a replayed finished call never borrows a later live outcome", () => {
    setMap(asSub("ask", "Asker", "completed", { result: "run 2 result" }));
    const v = renderControl({ action: "wait" }, { agents: [record("bg-ask", "ask", "Asker", "running", { run: 1 })] });
    expect(v.queryByTestId("roster-outcome")).toBeNull();
    expect(v.container.textContent).not.toContain("run 2 result");
  });
});
