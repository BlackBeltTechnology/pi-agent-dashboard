// @vitest-environment jsdom
/** Rules without a page (test-plan E32–E35, E48–E50, E54). */
import { compareKeys as coreCompareKeys } from "@blackbelt-technology/tix-api";
import { describe, expect, it } from "vitest";
import { compareKeys } from "../../shared/keys.js";
import { columnsOf, compareCards, type LoadedBoard, normalizeQuery, parseFilters, priorityBand, stateLabel, stateTone } from "../board-logic.js";
import { boardOf, card, WORKFLOW } from "./harness.js";

const NOW = Date.parse("2026-12-17T12:00:00Z");
const board = (cards: Parameters<typeof boardOf>[0], more: Parameters<typeof boardOf>[1] = {}) => boardOf(cards, more) as LoadedBoard;
const shown = (b: LoadedBoard, search: string) => columnsOf(b, parseFilters(search), NOW).flatMap((c) => c.cards.map((x) => x.key));
const states = (b: LoadedBoard, search: string) => columnsOf(b, parseFilters(search), NOW).map((c) => c.state);

describe("order", () => {
  it("E32: rank, then created, then key; unranked last", () => {
    const cards = [
      card("JNG-3", { rank: 3000 }),
      card("JNG-10"),
      card("JNG-5", { rank: 2000, created: "2026-12-01" }),
      card("JNG-2"),
      card("JNG-6", { rank: 2000, created: "2026-11-30" }),
      card("JNG-1", { rank: 1000 }),
    ];
    expect(cards.sort(compareCards).map((c) => c.key)).toEqual(["JNG-1", "JNG-6", "JNG-5", "JNG-3", "JNG-2", "JNG-10"]);
  });

  it("keys sort as the ticket format sorts them", () => {
    const keys = ["T-10", "T-2", "JNG-1", "A1-3", "T-999999999999999", "JNG-20"];
    expect([...keys].sort(compareKeys)).toEqual([...keys].sort(coreCompareKeys));
  });
});

describe("tones", () => {
  it("E48: a state takes the tone of its category, whatever the config says", () => {
    const withTones = { ...WORKFLOW, tones: { "in-review": "warning" } };
    for (const wf of [WORKFLOW, withTones]) expect(["backlog", "todo", "in-progress", "in-review", "done", "duplicate"].map((s) => stateTone(wf, s))).toEqual(["neutral", "neutral", "info", "info", "success", "success"]);
  });

  it("E33, E49: priorities fall into four bands, each with a glyph of its own", () => {
    const six = ["blocker", "critical", "major", "moderate", "minor", "trivial"];
    expect(six.map((p) => priorityBand(six, p)?.tone)).toEqual(["error", "error", "warning", "info", "info", "neutral"]);
    const four = ["a", "b", "c", "d"];
    expect(four.map((p) => priorityBand(four, p)?.tone)).toEqual(["error", "warning", "info", "neutral"]);
    expect(new Set(four.map((p) => priorityBand(four, p)?.icon)).size).toBe(4);
    expect(priorityBand(four, "urgent")).toBeUndefined();
  });

  it("a state without a label is named by its key", () => {
    const wf = { ...WORKFLOW, labels: { "in-review": "Ready For Test" } };
    expect([stateLabel(wf, "in-review"), stateLabel(wf, "todo"), stateLabel(wf, "constructor")]).toEqual(["Ready For Test", "todo", "constructor"]);
  });
});

describe("filters", () => {
  const b = board([
    card("JNG-12", { labels: ["ux"], priority: "high", assignee: "ada", title: "First" }),
    card("JNG-120", { labels: ["backend"], priority: "high" }),
    card("JNG-3", { labels: ["ux"], priority: "low", assignee: "ada" }),
    card("JNG-4", { labels: ["infra"], priority: "high", status: "in-review" }),
    card("JNG-5", { status: "backlog", components: ["api"], referenced_modules: ["judo-tatami"], type: "Bug" }),
    card("JNG-6", { status: "not-planned" }),
  ]);
  it.each([
    ["label=ux&label=backend&priority=high", ["JNG-12", "JNG-120"]],
    ["q=jng-12", ["JNG-12", "JNG-120"]],
    ["q=fIRSt", ["JNG-12"]],
    ["module=no-such-module", []],
    ["assignee=ada", ["JNG-3", "JNG-12"]],
    ["component=api&type=Bug&module=judo-tatami", ["JNG-5"]],
  ])("E34: %s", (search, keys) => {
    expect(shown(b, search).sort(compareKeys)).toEqual(keys);
  });

  it("E34, E50: statuses narrow the columns, in configured order and empty ones too", () => {
    expect(states(b, "status=in-review&status=backlog")).toEqual(["backlog", "in-review"]);
    expect(states(board([]), "status=in-review&status=backlog")).toEqual(["backlog", "in-review"]);
    expect(states(b, "status=qa-signoff")).toEqual([]);
    expect(parseFilters("status=qa-signoff").facets.status).toEqual(["qa-signoff"]);
  });

  it("E35: later done states come with closed=1", () => {
    expect(states(b, "")).toEqual(["backlog", "todo", "in-progress", "in-review", "done"]);
    expect(states(b, "closed=1")).toEqual(WORKFLOW.states);
    expect(normalizeQuery("status=not-planned", b)).toEqual({ search: "status=not-planned&closed=1", renamed: [] });
    expect(normalizeQuery("status=done", b).search).toBe("status=done");
  });

  it("an old done ticket read again by its key stays out of the default board", () => {
    const done = board([card("T-1", { status: "done", resolved: "2026-12-03" }), card("T-2", { status: "done", resolved: "2026-12-02" }), card("T-3", { status: "done" })]);
    expect(shown(done, "")).toEqual(["T-1"]);
    expect(shown(done, "closed=1")).toHaveLength(3);
  });
});

describe("former names", () => {
  const b = board([card("T-1", { status: "in-review", priority: "low" })], {
    workflow: { ...WORKFLOW, states: ["todo", "review", "done"], categories: { todo: "todo", review: "in-progress", done: "done" } },
    priorities: ["major", "minor"],
    formerNames: { status: { "in-review": "review" }, type: {}, priority: { low: "minor" } },
  });
  it("E54: a former filter value becomes the current one, with a notice", () => {
    expect(normalizeQuery("status=in-review", b)).toEqual({ search: "status=review", renamed: [{ from: "in-review", to: "review" }] });
    expect(normalizeQuery("priority=low&priority=minor", b)).toEqual({ search: "priority=minor", renamed: [{ from: "low", to: "minor" }] });
    expect(normalizeQuery("status=qa-signoff", b)).toEqual({ search: "status=qa-signoff", renamed: [] });
  });
  it("a card with a former name stands in the current column and matches the current filter", () => {
    expect(columnsOf(b, parseFilters("status=review&priority=minor"), NOW)).toMatchObject([{ state: "review", cards: [{ key: "T-1" }] }]);
  });
});
