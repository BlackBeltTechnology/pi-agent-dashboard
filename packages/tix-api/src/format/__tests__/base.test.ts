import { describe, expect, it } from "vitest";
import { checkTree } from "../index.js";
import { adapter, brief, check, create, type Event, move, ref, rules, tree } from "./helpers/fixture.js";

const SRC = { src: "jira" };
const FROM = { imported_from: "https://x.example/JNG-1" };
const folder = (events: Event[], fields: Record<string, string> = {}) => tree({ tickets: { "T-1": { events, static: fields } } });

describe("imported folders without a base", () => {
  it("allows source moves in imported folders only (E32)", () => {
    expect(check(folder([create(), move("todo", "done", SRC)]))).toMatchObject([{ rule: "src-move-not-imported", eventId: "000002" }]);
    expect(check(folder([create("in-review", SRC), move("in-review", "todo", SRC), move("todo", "in-progress", SRC)]))).toEqual([]);
    const orphan = check(folder([move("todo", "in-progress")]));
    expect(brief(orphan)).toEqual(["schema-missing-key T-1/ticket.md"]);
    expect(orphan[0].message).toContain("imported_from");
    expect(check(folder([move("todo", "in-progress")], FROM))).toEqual([]);
  });
  it("allows a source on any other event (E34)", () => {
    expect(check(folder([create(), { op: "assign", assignee: "Jane Doe", ...SRC }]))).toEqual([]);
  });
  it("does not take a folder with a second plain create for an imported one (X7)", () => {
    const list = [create("todo", SRC), create("todo"), move("todo", "done", SRC)];
    expect(rules(check(folder(list))).sort()).toEqual(["create-duplicate", "src-move-not-imported"]);
  });
});

it("ignores a merge base without a comparison base (X9)", () => {
  const files = folder([create("backlog"), move("backlog", "todo")]);
  expect(check(files, { mergeBase: ref(tree({ tickets: { "T-9": {} } })) })).toEqual(check(files));
});

it("reports an unreadable base file and treats a missing base folder as new (X17)", () => {
  const files = tree({ tickets: { "T-1": {}, "T-2": {} } });
  const base = { trackedFiles: [...files.keys()], adapter: adapter(files, { onRead: (p) => (p === "tickets/T-1/events.jsonl" ? Promise.reject(new Error("EIO")) : undefined) }) };
  expect(brief(check(files, { base }))).toEqual(["read-failed T-1/events.jsonl"]);
  const without = tree({ tickets: { "T-2": {} } });
  expect(checkTree(adapter(files), [...files.keys()], { base: ref(without) })).toEqual([]);
});
