import { readFileSync, writeFileSync } from "node:fs";
import { expect, it } from "vitest";
import { World } from "../../../../tix-api/test-support/world.js";
import { run, words } from "../../../test-support/run.js";

it("changes fields by flag without an editor (E109)", async () => {
  const world = await World.create({ "T-1": {}, "T-2": {} });
  // `run` fails the test when a process is started.
  for (const interactive of [false, true]) {
    expect((await run(world, words(`edit T-1 --rank ${interactive ? 1500 : 1000} --json`), { interactive })).code).toBe(0);
  }
  expect(world.front("T-1").rank).toBe(1500);
  await run(world, [...words("edit T-1 --component api --add-label a --add-label b --set fix_versions=[1.2] --title"), "New: title", "--rank", "", "--parent", "T-2"]);
  expect(world.front("T-1")).toMatchObject({ title: "New: title", components: ["api"], labels: ["a", "b"], fix_versions: ["1.2"], rank: null, parent: "T-2" });
  await run(world, [...words("edit T-1 --remove-label a --component"), "", "--parent", "", "--body-file", "-"], { readStdin: () => "From standard input." });
  expect(world.front("T-1")).toMatchObject({ components: [], labels: ["b"], parent: null });
  expect(world.read("tickets/T-1/ticket.md")).toContain("From standard input.");
});

it("takes `1.20` as a name where the key takes text, and as a number elsewhere", async () => {
  const world = await World.create({ "T-1": {} });
  world.editSchema("ticket", (s) => {
    s.properties.points = { type: "number" };
    s.properties.team = { type: "string" };
  });
  expect((await run(world, words("edit T-1 --set fix_versions=[1.20,2.0] --set points=1.5 --set team=007"))).code).toBe(0);
  expect((await run(world, ["edit", "T-1", "--set", "fix_versions= [1.20, 2.0] "])).stderr).toBe("");
  expect(world.front("T-1")).toMatchObject({ fix_versions: ["1.20", "2.0"], points: 1.5, team: "007" });
  const { code, json } = await run(world, words("edit T-1 --set rank=1.5 --json"));
  expect([code, json.error.details.field]).toEqual([2, "rank"]);
  expect(json.error.message).not.toContain("null");
});

it("refuses values that cannot be", async () => {
  const world = await World.create({ "T-1": {} });
  const before = world.snapshot();
  for (const line of [["--rank", "1.5"], ["--rank=-1"], ["--rank", "9007199254740992"], ["--set", "team"], ["--set", "labels=[a"], ["--set", "labels=a\nstatus: done"], ["--set", "status=done"]]) {
    const { code } = await run(world, ["edit", "T-1", ...line, "--json"]);
    expect([line, code]).toEqual([line, 2]);
  }
  expect(world.snapshot()).toEqual(before);
});

it("needs a terminal for the editor (E109)", async () => {
  const world = await World.create({ "T-1": {} });
  for (const [line, interactive] of [["edit T-1 --json", true], ["edit T-1 --json", false], ["edit T-1", false]] as const) {
    expect((await run(world, words(line), { interactive })).code).toBe(2);
  }
});

it("fails when the ticket changed while the editor was open (E109)", async () => {
  const world = await World.create({ "T-1": { static: { priority: "Low" } } });
  const { code, stderr } = await run(world, words("edit T-1"), {
    interactive: true,
    exec: {
      background: () => {},
      async interactive(_file, args) {
        expect((await run(world, words("move T-1 in-review"))).code).toBe(0);
        const path = args.at(-1) as string;
        writeFileSync(path, readFileSync(path, "utf8").replace("priority: Low", "priority: High"));
        return { code: 0 };
      },
    },
  });
  expect(code).toBe(1);
  expect(stderr).toMatch(/\(stale\)/);
  expect(world.events("T-1").at(-1)).toMatchObject({ op: "move", to: "in-review" });
  expect(world.front("T-1").priority).toBe("Low");
});
