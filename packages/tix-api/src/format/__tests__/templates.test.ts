import { expect, it } from "vitest";
import { parse } from "yaml";
import { getSchema } from "../index.js";
import { KINDS } from "../schemas.js";
import { check, template, tree } from "./helpers/fixture.js";

const parsed = () => parse(template("config.yaml"));
const keysOf = (node: unknown): string[] =>
  typeof node !== "object" || node === null ? [] : Object.entries(node).flatMap(([k, v]) => [...(Array.isArray(node) ? [] : [k]), ...keysOf(v)]);

it("unions events.jsonl and nothing else (E69)", () => {
  const lines = template("gitattributes").split("\n");
  expect(lines).toContain("tickets/*/events.jsonl merge=union");
  expect(lines).toContain("tickets/*/attachments/** filter=lfs diff=lfs merge=lfs -text");
  expect(lines.filter((l) => l.includes("comments.md") || l.includes("eol"))).toEqual([]);
});

it("carries no former or retired name and no transition graph (E197)", () => {
  const used = [parsed(), ...KINDS.map((k) => ({ annotations: Object.values(getSchema(k)?.properties ?? {}).flatMap((p) => Object.keys(p as object)) }))];
  const forbidden = ["formerly", "inverse_formerly", "retired", "transitions"];
  expect(keysOf(used[0]).filter((k) => forbidden.includes(k))).toEqual([]);
  expect(used.slice(1).flatMap((u) => u.annotations).filter((k: string) => forbidden.includes(k))).toEqual([]);
  expect(parsed().workflow.labels).toBeDefined();
});

it("holds the two default search weights in order (E229)", () => {
  expect(parsed().search_weights).toEqual([
    { when: { status_category: "done", changes: { exists: true } }, factor: 0.6 },
    { when: { status_category: "done" }, factor: 0.8 },
  ]);
});

it("is a valid config with the GitHub-status workflow (E317)", () => {
  const config = parsed();
  expect(check(tree({ config, tickets: {} }))).toEqual([]);
  expect(config.workflow).toEqual({
    states: ["backlog", "todo", "in-progress", "in-review", "done", "not-planned", "duplicate"],
    initial: "backlog",
    start: "in-progress",
    ready: "todo",
    category: { backlog: "todo", todo: "todo", "in-progress": "in-progress", "in-review": "in-progress", done: "done", "not-planned": "done", duplicate: "done" },
    labels: { backlog: "Backlog", todo: "Todo", "in-progress": "In progress", "in-review": "In review", done: "Done", "not-planned": "Not planned", duplicate: "Duplicate" },
  });
  expect(config.relations).toEqual(expect.arrayContaining([
    { name: "blocks", inverse: "is_blocked_by" },
    { name: "duplicates", inverse: "is_duplicated_by" },
    { name: "relates_to", inverse: "relates_to" },
  ]));
  expect(config.resolutions.filter((r: string) => /duplicate|won|wont|planned/i.test(r))).toEqual([]);
});
