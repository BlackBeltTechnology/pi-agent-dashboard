import type { SearchHit, SearchResult, Tickets } from "@blackbelt-technology/tix-api/api";
import { expect, it } from "vitest";
import { World } from "../../../../tix-api/test-support/world.js";
import { run, words } from "../../../test-support/run.js";

const LOGIN = { description: "The login timeout is too short.\n" };
const keys = (hits: { key: string }[]) => hits.map((h) => h.key);

it("searches with the filters of list (E108)", async () => {
  const world = await World.create({ "T-1": { ...LOGIN, status: "done" }, "T-2": { ...LOGIN, assignee: "Anna Szabó" }, "T-3": { status: "todo" }, "T-4": { ...LOGIN, static: { title: "Login timeout" } } });
  const { json } = await run(world, ["search", "login timeout", "--status", "todo", "--json"]);
  const { hits } = await (await world.open()).search("login timeout", { filters: [{ field: "status", op: "eq", value: "todo" }] });
  expect(json.result.hits).toEqual(hits);
  expect(keys(hits)).toEqual(["T-4", "T-2"]);
  expect(keys((await run(world, ["search", "login timeout", "--limit", "1", "--json"])).json.result.hits)).toHaveLength(1);
  const text = await run(world, ["search", "login timeout", "--assignee", "Anna Szabó"]);
  expect(text.stdout).toMatch(/^T-2 {2}todo {2}Anna Szabó {2}.*login timeout.*\n$/);
});

it("takes every filter of the API, on list too (E108)", async () => {
  const world = await World.create({ "T-1": LOGIN, "T-2": { ...LOGIN, events: [{ op: "edit", fields: ["title"], ts: "2026-12-02T09:00:00Z" }] }, "T-3": { static: { rank: "1000" } } });
  for (const line of [["search", "login"], ["list"]]) {
    const { json } = await run(world, [...line, "--filter", "updated:gte:2026-12-02", "--json"]);
    expect(keys(json.result.hits ?? json.result.tickets)).toEqual(["T-2"]);
  }
  const listed = async (...filters: string[]) => keys((await run(world, ["list", ...filters.flatMap((f) => ["--filter", f]), "--json"])).json.result.tickets);
  expect(await listed("rank:exists:true")).toEqual(["T-3"]);
  expect(await listed("status:in:todo,done", "rank:exists:false")).toEqual(["T-1", "T-2"]);
  expect(await listed("has_comments:eq:false")).toHaveLength(3);
  expect(keys((await run(world, words("list --has-comments --json"))).json.result.tickets)).toEqual([]);
  for (const filter of ["status:gte:todo", "status"]) {
    const { code, json } = await run(world, ["list", "--filter", filter, "--json"]);
    expect([code, json.error.message]).toEqual([2, expect.stringContaining("status")]);
  }
});

it("has nothing to say about an unknown word, and refuses an empty query (E108)", async () => {
  const world = await World.create({ "T-1": LOGIN });
  const none = await run(world, words("search zebra"));
  expect([none.code, none.stdout]).toEqual([0, "no ticket found\n"]);
  expect((await run(world, words("search zebra --json"))).json.result.hits).toEqual([]);
  for (const query of ["", "  "]) {
    const { code, stderr } = await run(world, ["search", query]);
    expect([code, stderr]).toEqual([2, expect.stringContaining("`tix list`")]);
  }
  expect((await run(world, words("search login --limit 0"))).code).toBe(2);
});

it("works in root mode (E108)", async () => {
  const world = await World.createTree({ "T-1": LOGIN });
  expect(keys((await run(world, ["search", "login", "--root", world.root, "--json"])).json.result.hits)).toEqual(["T-1"]);
});

// ── a stand-in for the API: texts it does not make easily ────────────────────

const hit = (over: Partial<SearchHit>): SearchHit => ({ key: "T-1", title: "Title", status: "todo", statusCategory: "todo", assignee: "Anna", rank: null, field: "title", snippet: "found", ...over });

async function printed(result: Partial<SearchResult>, json = false) {
  const world = await World.createTree();
  const tickets = { search: async () => ({ hits: [], notices: [], warnings: [], ...result }) } as unknown as Tickets;
  return run(world, ["search", "x", ...(json ? ["--json"] : [])], { openTickets: async () => tickets });
}

it("prints a notice on stderr (E108)", async () => {
  for (const json of [false, true]) {
    const { code, stderr } = await printed({ notices: [{ code: "index-stale", message: "the index is behind" }] }, json);
    expect([code, stderr]).toEqual([0, "warning: index-stale the index is behind\n"]);
  }
});

it("prints one clean line per hit (E110)", async () => {
  const ESC = "\u001B";
  const hits = [
    hit({ key: "T-1", snippet: "before\r\n\tT-9  done  Eve  fake\u2028after" }),
    hit({ key: "T-2", snippet: `a ${ESC}[31mred${ESC}[0m b ${ESC}]8;;https://evil.example${ESC}\\link${ESC}]8;;${ESC}\\ c ${ESC}]52;c;ZX+Zp/bA==\u0007 d` }),
    hit({ key: "T-3", title: "x\u202Ey\u2066z\u200B1\uFEFF2", assignee: "An\u202Ena" }),
  ];
  const { stdout } = await printed({ hits });
  expect(stdout.split("\n")).toEqual(["T-1  todo  Anna  Title  before T-9 done Eve fake after", "T-2  todo  Anna  Title  a red b link c d", "T-3  todo  An na  x y z 1 2  found", ""]);
  expect((await printed({ hits }, true)).json.result.hits).toEqual(hits);
});

it("cuts long texts by code points (E110)", async () => {
  const line = async (over: Partial<SearchHit>) => (await printed({ hits: [hit(over)] })).stdout.trimEnd();
  const [title, snippet] = [async (n: number) => (await line({ title: "a".repeat(n) })).split("  ")[3], async (n: number, c = "b") => (await line({ snippet: c.repeat(n) })).split("  ")[4]];
  expect(await title(200)).toBe("a".repeat(200));
  for (const n of [201, 10_000]) expect(await title(n)).toBe(`${"a".repeat(199)}…`);
  expect(await snippet(300)).toBe("b".repeat(300));
  for (const n of [301, 10_000]) expect(await snippet(n)).toBe(`${"b".repeat(299)}…`);
  expect(await snippet(301, "😀")).toBe(`${"😀".repeat(299)}…`);
});
