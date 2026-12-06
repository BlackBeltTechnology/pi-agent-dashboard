/**
 * Designed `subagents:mail` / `subagents:run` cards: whole mail summaries, cut notes,
 * run identity + stats, and run details through the payload seam.
 *
 * See change: background-subagent-ux (test-plan #E9–#E12; D6).
 * See change: add-designed-subagent-cards (roster rows; test-plan #E20–#E29, #F1, #X1, #X2).
 */
import type { CustomEntryRendererProps } from "@blackbelt-technology/pi-dashboard-shared/dashboard-plugin/slot-props.js";
import { cleanup, fireEvent } from "@testing-library/react";
import type React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SubagentState } from "../types.js";

let subagents: ReadonlyMap<string, SubagentState> = new Map();
vi.mock("@blackbelt-technology/dashboard-plugin-runtime", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@blackbelt-technology/dashboard-plugin-runtime")>()),
  useSessionPluginState: () => subagents,
}));

const { SubagentMailCard, SubagentRunCard } = await import("../SubagentEntryCards.js");
const { renderCard } = await import("./card-test-harness.js");
const render = (ui: React.ReactElement, real = false) => renderCard(ui, real);
type View = ReturnType<typeof renderCard>;
beforeEach(() => {
  subagents = new Map();
});

const props = (customType: string, body: string): CustomEntryRendererProps => ({
  customType,
  body,
  timestamp: 0,
  sessionId: "s1",
  expanded: false,
  onToggle: () => {},
  payloadLoading: false,
});
const states = (v: View) => v.queryAllByTestId("roster-row").map((r) => r.getAttribute("data-state"));

afterEach(() => cleanup());

// ─── add-designed-subagent-cards ─────────────────────────────────────────────

const asSub = (id: string, extra: Record<string, unknown> = {}): SubagentState =>
  ({ id, type: "Impl", displayName: "Impl", description: "Implement the thing", status: "completed", ...extra }) as SubagentState;
const setMap = (...subs: SubagentState[]) => {
  subagents = new Map(subs.map((s) => [s.id, s]));
};
const runProps = (body: string, extra: Partial<CustomEntryRendererProps> = {}): CustomEntryRendererProps => ({
  ...props("subagents:run", body),
  ...extra,
});

describe("subagents:mail whole summaries (#E20–#E25)", () => {
  const summary8 = Array.from({ length: 8 }, (_, i) => `summary line ${i + 1}`).join("\n");
  const BODY = `Background subagent updates:

✓ bg-f30fa1 done (run 1 · 14 turns · 52k tokens, cwd /Users/me/repo/.worktrees/os-x): ${summary8}
  → continue it: AgentControl({ action: "steer", id: "bg-f30fa1", message: "…", mode: "followUp" })

⏸ bg-5c21e0 is BLOCKED until you answer (asked 42s ago)
  q1: "First line of the question
second line
third line?"
  → reply now: AgentControl({ action: "reply", id: "bg-5c21e0", question_id: "q1", answer: "…" })

✗ bg-91d4aa failed (run 2): provider error: 529 overloaded

answer all at once: AgentControl({ action: "reply", replies: [{ id, question_id, answer }, …] })`;

  it("keeps every summary line and a multi-line question; drops hints (#E20)", () => {
    const v = render(<SubagentMailCard {...props("subagents:mail", BODY)} />);
    expect(v.getByTestId("subagent-mail-card").textContent).toContain("Background subagent updates· 3 events");
    expect(states(v)).toEqual(["done", "asking", "failed"]);
    fireEvent.click(v.getByTestId("roster-outcome-toggle"));
    expect(v.getAllByTestId("md")[0].textContent).toBe(summary8);
    expect(v.getByTestId("roster-question-text").textContent).toBe("First line of the question\nsecond line\nthird line?");
    expect(v.getByTestId("roster-question-id").textContent).toBe(" · q1");
    expect(v.container.textContent).not.toContain("AgentControl(");
  });

  it("keeps arrow lines that are not producer hints (#E21)", () => {
    const body = `✓ bg-1 done (run 1): did it\n→ next: run the suite\n  → continue it: something else`;
    const v = render(<SubagentMailCard {...props("subagents:mail", body)} />);
    expect(v.getByTestId("md").textContent).toBe("did it\n→ next: run the suite\n  → continue it: something else");
  });

  it.each([
    ["store cut", `✓ bg-1 done (run 1): head\n…[1200 chars hidden]…\ntail\n\n✗ bg-2 failed (run 1): boom`],
    ["display cut", `«40 earlier lines hidden»\n✓ bg-1 done (run 1): head\n\n✗ bg-2 failed (run 1): boom`],
  ])("flags a %s and still parses later events (#E22)", (_l, body) => {
    const v = render(<SubagentMailCard {...props("subagents:mail", body)} />);
    expect(v.getByTestId("subagent-mail-cut").textContent).toBe("Part of this update was cut in transit");
    expect(states(v)).toEqual(["done", "failed"]);
  });

  it("shows live stats only for the same run; run and worktree from the event line (#E23)", () => {
    const body = "✓ bg-3817a3 done (run 1 · 7 turns · 41k tokens, cwd /Users/me/repo/.worktrees/os-x): ok";
    const sub = (run: number) => asSub("A", { backgroundId: "bg-3817a3", run, tokens: { input: 1, output: 1, total: 41_200 }, durationMs: 5_000 });
    setMap(sub(1));
    const same = render(<SubagentMailCard {...props("subagents:mail", body)} />);
    expect(same.getByTestId("roster-row-stats").textContent).toBe("run 1 · 41k tokens · 5s · .worktrees/os-x");
    same.unmount();
    setMap(sub(2));
    const other = render(<SubagentMailCard {...props("subagents:mail", body)} />);
    expect(other.getByTestId("roster-row-stats").textContent).toBe("run 1 · .worktrees/os-x");
  });

  it("treats the body as untrusted text (#E24)", () => {
    const q = `⏸ bg-1 is BLOCKED until you answer (asked 1s ago)\n  q1: "<img src=x onerror=alert(1)>"`;
    const qv = render(<SubagentMailCard {...props("subagents:mail", q)} />, true);
    expect(qv.getByTestId("roster-question-text").textContent).toBe("<img src=x onerror=alert(1)>");
    expect(qv.container.querySelector("img")).toBeNull();
    qv.unmount();
    const s = `✓ bg-1 done (run 1): <img src=x onerror=alert(1)>\n[x](javascript:alert(1))`;
    const sv = render(<SubagentMailCard {...props("subagents:mail", s)} />, true);
    expect(sv.container.querySelectorAll("[onerror]")).toHaveLength(0);
    expect(sv.container.querySelectorAll('a[href^="javascript:"]')).toHaveLength(0);
    sv.unmount();
    const plain = render(<SubagentMailCard {...props("subagents:mail", "no events here")} />);
    expect(plain.getByTestId("subagent-entry-plain").textContent).toBe("no events here");
  });

  it("collapses a long summary locally, without a payload request (#E25)", () => {
    const onToggle = vi.fn();
    const body = `✓ bg-1 done (run 1): ${"x".repeat(900)}`;
    const v = render(<SubagentMailCard {...props("subagents:mail", body)} onToggle={onToggle} />);
    fireEvent.click(v.getByTestId("roster-outcome-toggle"));
    expect(v.getByTestId("md").textContent).toBe("x".repeat(900));
    expect(onToggle).not.toHaveBeenCalled();
    expect(v.queryByTestId("run-details-toggle")).toBeNull();
  });
});

describe("subagents:run card (#E26–#E29, #F1, #X1, #X2)", () => {
  const body = (data: Record<string, unknown>) => JSON.stringify({ id: "bg-f30fa1", agentId: "f9944afd", run: 1, ...data });
  const pill = (v: View) => v.getByTestId("roster-pill").textContent;

  it.each([
    ["completed", { status: "completed", result: "ok" }, "✓Done", "ok", false],
    ["idle", { status: "idle", result: "ok" }, "✓Done", "ok", false],
    ["stopped, no result", { status: "stopped" }, "■Stopped", null, false],
    ["error", { status: "error", result: "boom" }, "✖Failed", "boom", true],
    ["failed", { status: "failed", result: "boom" }, "✖Failed", "boom", true],
    ["aborted", { status: "aborted", result: "partial" }, "⊖Aborted", "partial", false],
    ["no status + result", { result: "ok" }, "✓Done", "ok", false],
  ])("%s (#E26)", (_l, data, expected, outcome, failed) => {
    const v = render(<SubagentRunCard {...runProps(body(data))} />);
    expect(pill(v)).toBe(expected);
    expect(v.queryByTestId("roster-outcome")?.textContent ?? null).toBe(outcome);
    expect(v.queryByTestId("roster-outcome")?.getAttribute("data-failed") === "true").toBe(failed);
  });

  it.each([
    ["unknown status", body({ status: "zzz", result: "x" })],
    ["no status, no result", body({})],
  ])("plain fallback: %s (#E26)", (_l, b) => {
    const v = render(<SubagentRunCard {...runProps(b)} />);
    expect(v.getByTestId("subagent-entry-plain").textContent).toBe(b);
    expect(v.queryAllByTestId("roster-row")).toHaveLength(0);
  });

  it("shows identity and stats; an old entry keeps its bg id + outcome (#E27)", () => {
    const v = render(
      <SubagentRunCard
        {...runProps(body({ status: "completed", result: "Reviewed", subagentType: "CodeReviewer", description: "Review the diff", turnCount: 70, tokens: "119.1k", durationMs: 236087 }))}
      />,
    );
    expect(v.getByTestId("roster-row-title").textContent).toBe("CodeReviewer");
    expect(v.getByTestId("roster-row-task").textContent).toBe("Review the diff");
    expect(v.getByTestId("roster-row-stats").textContent).toBe("run 1 · turn 70 · 119.1k tokens · 3m 56s");
    expect(v.getByTestId("subagent-run-card").textContent).toContain("Background run ended· run 1");
    v.unmount();
    const old = render(<SubagentRunCard {...runProps(body({ status: "completed", result: "Old result" }))} />);
    expect(old.getByTestId("roster-row-title").textContent).toBe("bg-f30fa1");
    expect(old.getByTestId("roster-outcome").textContent).toBe("Old result");
    expect(old.getByTestId("roster-open-disabled").getAttribute("title")).toBe("Not loaded in this view");
  });

  it("loads the full entry on demand (#E28)", () => {
    const onToggle = vi.fn();
    const stored = `${"a".repeat(1990)}\n…[8000 chars hidden]…\n${"z".repeat(1990)}`;
    const b = body({ status: "completed", result: stored });
    const v = render(<SubagentRunCard {...runProps(b, { entryId: "e1", onToggle })} />);
    fireEvent.click(v.getByTestId("run-details-toggle"));
    expect(onToggle).toHaveBeenCalledTimes(1);
    v.rerender(<SubagentRunCard {...runProps(b, { entryId: "e1", onToggle, expanded: true, payloadLoading: true })} />);
    expect(v.getByTestId("run-details-toggle").getAttribute("aria-busy")).toBe("true");
    expect(v.getByTestId("roster-outcome-preview").textContent).toBe(stored);
    const full = "f".repeat(12_000);
    const entries = Array.from({ length: 20 }, (_, i) => ({ kind: "text", text: `step ${i}` }));
    const payload = { id: "bg-f30fa1", status: "completed", result: full, details: { entries, entriesOmitted: 63 } };
    v.rerender(<SubagentRunCard {...runProps(b, { entryId: "e1", onToggle, expanded: true, payload })} />);
    expect(v.getByTestId("md").textContent).toBe(full);
    expect(v.getAllByTestId("entry-line")).toHaveLength(20);
    expect(v.getByTestId("run-timeline-omitted").textContent).toBe(" · 63 earlier entries omitted");
    expect(v.getByTestId("roster-open-disabled")).not.toBeNull();
  });

  it("offers run details on every card with an entry id, also on the plain fallback (#E29)", () => {
    const stopped = render(<SubagentRunCard {...runProps(body({ status: "stopped" }), { entryId: "e1" })} />);
    expect(stopped.getAllByTestId("run-details-toggle")).toHaveLength(1);
    stopped.unmount();
    const plain = render(<SubagentRunCard {...runProps("{not json", { entryId: "e2" })} />);
    expect(plain.getByTestId("subagent-entry-plain").textContent).toBe("{not json");
    expect(plain.getAllByTestId("run-details-toggle")).toHaveLength(1);
    plain.unmount();
    const noId = render(<SubagentRunCard {...runProps(body({ status: "completed", result: "ok" }))} />);
    expect(noId.queryAllByTestId("run-details-toggle")).toHaveLength(0);
  });

  it("keeps the last payload visible while a re-expand loads (#F1)", () => {
    const b = body({ status: "completed", result: "short" });
    const p1 = { result: "P1 result", details: { entries: [{ kind: "text", text: "p1 step" }] } };
    const p2 = { result: "P2 result", details: { entries: [{ kind: "text", text: "p2 step" }] } };
    const v = render(<SubagentRunCard {...runProps(b, { entryId: "e1", expanded: true, payload: p1 })} />);
    expect(v.getByTestId("md").textContent).toBe("P1 result");
    v.rerender(<SubagentRunCard {...runProps(b, { entryId: "e1", expanded: false })} />);
    v.rerender(<SubagentRunCard {...runProps(b, { entryId: "e1", expanded: true, payloadLoading: true })} />);
    expect(v.getByTestId("md").textContent).toBe("P1 result");
    expect(v.getByTestId("run-timeline").textContent).toContain("p1 step");
    v.rerender(<SubagentRunCard {...runProps(b, { entryId: "e1", expanded: true, payload: p2 })} />);
    expect(v.getByTestId("md").textContent).toBe("P2 result");
    expect(v.getByTestId("run-timeline").textContent).toContain("p2 step");
  });

  it("degrades to the stored result as plain text on a miss (#X1)", () => {
    const b = body({ status: "completed", result: "stored **result**" });
    const v = render(<SubagentRunCard {...runProps(b, { entryId: "e1", expanded: true, payloadError: "entry not found" })} />);
    expect(v.getByTestId("roster-outcome-plain").textContent).toBe("stored **result**");
    expect(v.queryByTestId("md")).toBeNull();
    expect(v.getByTestId("run-details-unavailable").textContent).toBe("Full entry unavailable");
    expect(v.queryByTestId("run-timeline")).toBeNull();
  });

  it("shows a busy toggle and the body outcome while loading (#X2)", () => {
    const b = body({ status: "completed", result: "body outcome" });
    const v = render(<SubagentRunCard {...runProps(b, { entryId: "e1", expanded: true, payloadLoading: true })} />);
    expect(v.getByTestId("run-details-toggle").getAttribute("aria-busy")).toBe("true");
    expect(v.getByTestId("md").textContent).toBe("body outcome");
    expect(v.queryByTestId("run-timeline")).toBeNull();
  });
});

describe("CodeRabbit round 1 regressions (run card)", () => {
  const body = (data: Record<string, unknown>) => JSON.stringify({ id: "bg-f30fa1", agentId: "A", run: 1, ...data });

  it("an empty fetched result replaces the stored outcome", () => {
    const b = body({ status: "completed", result: "Stored result" });
    const v = render(<SubagentRunCard {...runProps(b, { entryId: "e1", expanded: true, payload: { result: "", details: { entries: [] } } })} />);
    expect(v.queryByTestId("roster-outcome")).toBeNull();
    expect(v.container.textContent).not.toContain("Stored result");
  });

  it("identity comes from the entry before session state", () => {
    setMap(asSub("A", { displayName: "Impl", backgroundId: "bg-f30fa1" }));
    const v = render(<SubagentRunCard {...runProps(body({ status: "completed", result: "ok", subagentType: "CodeReviewer", description: "Review" }))} />);
    expect(v.getByTestId("roster-row-title").textContent).toBe("CodeReviewer");
    expect(v.getByTestId("roster-row-task").textContent).toBe("Review");
  });
});
