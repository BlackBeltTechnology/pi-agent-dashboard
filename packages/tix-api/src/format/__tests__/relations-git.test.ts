import { expect, it } from "vitest";
import { checkTree } from "../index.js";
import { adapter, create, type Event, events, link, regenerateAll, rules, text, tree, unlink } from "./helpers/fixture.js";
import { mergeBranches } from "./helpers/git.js";

it("reports the old parent after two re-parentings, until it unlinks (X22)", () => {
  const at = (id: string, hour: number) => ({ id, ts: `2026-11-20T1${hour}:00:00Z` });
  const build = (more: Record<string, Event[]>) => tree({ tickets: Object.fromEntries(["JNG-1", "JNG-2", "JNG-30"].map((k) => [k, { events: [create(), ...(more[k] ?? [])] }])) });
  const a = build({ "JNG-30": [link("parent", "JNG-1", at("AAAAA1", 0))], "JNG-1": [link("child", "JNG-30", at("AAAAA2", 0))] });
  const b = build({ "JNG-30": [link("parent", "JNG-2", at("BBBBB1", 1))], "JNG-2": [link("child", "JNG-30", at("BBBBB2", 1))] });
  const { merged, tip } = mergeBranches(build({}), a, b);
  for (const key of ["JNG-1", "JNG-2", "JNG-30"]) merged.set(`tickets/${key}/ticket.md`, text(a, `tickets/${key}/ticket.md`));
  const run = () => checkTree(adapter(regenerateAll(merged)), [...merged.keys()], { base: tip });
  const found = run();
  expect(rules(found)).toEqual(["relation-asymmetric"]);
  expect(found[0].message).toMatch(/JNG-1.*JNG-30/);
  expect(text(merged, "tickets/JNG-30/ticket.md")).toContain("parent: JNG-2\n");
  const path = "tickets/JNG-1/events.jsonl";
  merged.set(path, text(merged, path) + events(unlink("child", "JNG-30", at("CCCCCC", 2))));
  expect(run()).toEqual([]);
});
