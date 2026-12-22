import { describe, expect, it } from "vitest";
import { parse } from "yaml";
import { type Condition, evaluateCondition, type FolderState, readFolderState, searchWeight } from "../index.js";
import { brief, check, config, create, type Event, folder, link, template, tree } from "./helpers/fixture.js";

const rows = (list: [Condition, FolderState, boolean][]) => {
  for (const [condition, state, expected] of list) expect(evaluateCondition(state, condition), JSON.stringify([condition, state])).toBe(expected);
};

describe("evaluateCondition", () => {
  it("matches any element of a list (E221)", () => {
    rows([
      [{ components: "ESM" }, { components: ["ESM", "Runtime"] }, true],
      [{ components: "ESM" }, { components: ["esm"] }, true],
      [{ components: "ESM" }, { components: [] }, false],
      [{ components: { in: ["Foo", "runtime"] } }, { components: ["ESM", "Runtime"] }, true],
    ]);
  });
  it("compares numbers as numbers (E222)", () => {
    const lte = { rank: { lte: 3000 } };
    rows([[lte, { rank: 2000 }, true], [lte, { rank: 3000 }, true], [lte, { rank: 3001 }, false], [lte, { rank: 10_000 }, false], [lte, { rank: "" }, false], [{ rank: { gte: 0 } }, { rank: "" }, false], [{ rank: "5" }, { rank: 5 }, true], [{ rank: 5 }, { rank: 5 }, true]]);
  });
  it("ignores case and edge spaces and matches nothing empty (E223)", () => {
    rows([[{ status_category: "Done" }, { status_category: "done" }, true], [{ status_category: "  done " }, { status_category: "done" }, true], [{ assignee: "Jane" }, { assignee: "" }, false], [{ assignee: "" }, { assignee: "" }, false]]);
  });
  it("reads ticket.md over relations.md (E224)", () => {
    const events: Event[] = [create(), link("parent", "JNG-1"), link("blocks", "JNG-20"), { op: "link", change: "x", path: "openspec/changes/x" }];
    const files = folder("JNG-10", { events }, config());
    const { state } = readFolderState({ ...files, "relations.md": files["relations.md"].replace("parent: JNG-1", "parent: JNG-2") }, config());
    rows([[{ parent: "JNG-1" }, state ?? {}, true], [{ parent: "JNG-2" }, state ?? {}, false], [{ blocks: "JNG-20" }, state ?? {}, true], [{ changes: { exists: true } }, state ?? {}, true]]);
    const bare = readFolderState({ "ticket.md": folder("JNG-10", {}, config())["ticket.md"] }, config()).state ?? {};
    rows([[{ changes: { exists: false } }, bare, true], [{ changes: { exists: true } }, bare, false]]);
  });
  it("compares dates and wants every field to hold (E225)", () => {
    const from = parse("created: {gte: 2027-01-01}", { version: "1.2" });
    const both = { status_category: "done", rank: { lte: 5 } };
    rows([[from, { created: "2027-01-01" }, true], [from, { created: "2026-12-31" }, false], [both, { status_category: "done", rank: 9 }, false], [both, { status_category: "todo", rank: 1 }, false], [both, { status_category: "done", rank: 1 }, true]]);
  });
  it("returns false for anything ill-formed, without throwing (X44)", () => {
    rows([[{ rank: { lte: 5 } }, { rank: "abc" }, false], [{ components: "x" }, { components: "x" }, true], [{ nope: "x" }, {}, false], [{ constructor: { exists: true } }, {}, false], [{ rank: { lte: null } }, { rank: 1 }, false], [{ rank: {} }, { rank: 1 }, false], [{ rank: { gte: 1, lte: 5 } }, { rank: 3 }, false], [{}, { rank: 1 }, false]]);
    expect(evaluateCondition({}, null as unknown as Condition)).toBe(false);
  });
});

describe("search weights", () => {
  const rules = parse(template("config.yaml")).search_weights;
  it("takes the first matching rule (E227)", () => {
    const change = { changes: ["openspec/changes/x"] };
    const states: FolderState[] = [{ status_category: "done", ...change }, { status_category: "done", changes: [] }, { status_category: "in-progress", ...change }, { status_category: "todo" }];
    expect(states.map((s) => searchWeight(s, rules))).toEqual([0.6, 0.8, 1, 1]);
    expect(searchWeight(states[0], [...rules].reverse())).toBe(0.8);
    expect(searchWeight(states[0], [])).toBe(1);
  });
  const weigh = (rule: unknown) => brief(check(tree({ config: config((c) => (c.search_weights = [rule])), tickets: {} })));
  it("bounds the factor (E228)", () => {
    const factor = (value: unknown) => weigh({ when: { status: "done" }, factor: value });
    for (const bad of [0, -0.1, 1.0000001, 1.5, "0.5"]) expect(factor(bad), String(bad)).toEqual(["search-weight-factor config.yaml"]);
    for (const good of [0.0001, 1]) expect(factor(good)).toEqual([]);
    expect(weigh({ when: { status: "done" } })).toEqual(["schema-missing-key config.yaml"]);
    expect(check(tree({ config: config((c) => (c.search_weights = [])), tickets: {} }))).toEqual([]);
  });
  it.each<[object]>([
    [{ changes: "exists", rank: { gt: 1 } }], [{ rank: { gte: 1, lte: 5 } }], [{ rank: { gt: 1 } }], [{ status: { in: "done" } }], [{ changes: { exists: "yes" } }], [{ status: { eq: "done" } }],
    [{ status: { gte: "done" } }], [{ rank: { lte: "abc" } }], [{}], [{ nope: "x" }], [{ status: ["done"] }], [{ status: { in: [] } }], [{ labels: { gte: 1 } }], [{ created: { gte: "soon" } }], [{ title: 5 }],
  ])("rejects the condition %j (E226)", (when) => {
    expect(new Set(weigh({ when, factor: 0.5 }))).toEqual(new Set(["condition-shape config.yaml"]));
  });
  it.each<[object]>([[{ rank: { gte: 1 } }], [{ status: { in: ["done"] } }], [{ changes: { exists: false } }], [{ created: { gte: "2027-01-01" } }], [{ blocks: "JNG-1" }], [{ rank: "5" }]])("accepts the condition %j (E226)", (when) => {
    expect(weigh({ when, factor: 0.5 })).toEqual([]);
  });
});
