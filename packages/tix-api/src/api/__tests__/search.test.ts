import { describe, expect, it } from "vitest";
import { fails, type Seed, World } from "../../../test-support/world.js";
import type { TicketFilter } from "../types.js";

const titled = (title: string, more: Seed = {}): Seed => ({ ...more, static: { title: `"${title}"`, ...more.static } });
const comment = (text: string) => `### 2026-12-02 10:00 · Anna Szabó · n-AAAAAA\n\n${text}\n`;

async function searching(seeds: Record<string, Seed>, config?: Parameters<typeof World.create>[1]) {
  const world = await World.create(seeds, { origin: false, ...config });
  const tickets = await world.open();
  const search = async (query: string, ...rest: Parameters<typeof tickets.search> extends [string, ...infer R] ? R : never) => (await tickets.search(query, ...rest)).hits.map((h) => h.key);
  return { world, tickets, search };
}

describe("by key and title (S1)", () => {
  it("the exact ticket comes first, open or closed", async () => {
    const noise = Object.fromEntries(Array.from({ length: 20 }, (_, i) => [`T-${100 + i}`, titled("Validate the names again", { description: "See T-9. Validate names, validate names.\n" })]));
    const { search } = await searching({ ...noise, "T-9": titled("Something else", { status: "done" }), "T-10": titled("Validate names", { status: "done" }) });
    expect((await search("t-9"))[0]).toBe("T-9");
    for (const query of ["validate names", "VALIDATE  names", "Válidate names"]) expect((await search(query))[0]).toBe("T-10");
    expect(await search("T-9", { filters: [{ field: "status", op: "eq", value: "todo" }] })).not.toContain("T-9");
  });
});

describe("by words (S2)", () => {
  it("every word before some, words as typed before other forms", async () => {
    const { search, tickets } = await searching({
      "T-5": titled("A timeout", { comments: comment("The login page.") }),
      "T-6": titled("The login"),
      "T-7": titled("On validation"),
      "T-8": titled("Kedves Vevő"),
      "T-11": titled("It is connected"),
      "T-12": titled("Please connect it"),
      "T-13": titled("foo or bar"),
      "T-14": titled("connected timeouts"),
    });
    expect(await search("login timeout")).toEqual(["T-5", "T-6", "T-14"]);
    expect(await search("validat")).toEqual(["T-7"]);
    expect(await search("validates")).toEqual(["T-7"]);
    expect((await search("connect"))[0]).toBe("T-12");
    expect(await search("connect")).toEqual(expect.arrayContaining(["T-11", "T-14"]));
    expect(await search("vevo")).toEqual(["T-8"]);
    // One word in another form, the other cut short.
    expect((await search("connecting timeou"))[0]).toBe("T-14");
    expect(await search("foo & bar")).toEqual(["T-13"]);
    expect((await search("the")).toSorted()).toEqual(["T-5", "T-6"]);
    for (const query of ['a"b OR (', "NEAR(foo)", "title:foo", "foo*", "-foo", "AND", "^foo"]) await search(query);
    for (const query of ["---", "", "  ", '" ( &']) expect((await fails(tickets.search(query), "usage")).message).toContain("list");
  });

  it("common words do not count beside others", async () => {
    const { search } = await searching({ "T-1": titled("login"), "T-2": titled("the login page of something else") });
    expect(await search("the login")).toEqual(["T-1", "T-2"]);
  });

  it("a key in a query is one word", async () => {
    const { search } = await searching({ "T-1": titled("about JNG-50"), "T-2": titled("JNG and 50 apart") });
    expect(await search("see JNG-50")).toEqual(["T-1"]);
  });
});

describe("results (S3)", () => {
  it("are tickets, filtered by their state and ordered by weight", async () => {
    const { search, tickets } = await searching({
      "T-1": titled("Closed", { status: "done", comments: comment("zebra") }),
      "T-2": titled("Three times", { description: "giraffe\n", comments: `${comment("giraffe")}\n${comment("giraffe").replace("n-AAAAAA", "n-BBBBBB")}` }),
      // Without weights the newer key would come first.
      "T-3": titled("Equal text"),
      "T-4": titled("Equal text", { status: "done" }),
    });
    const todo: TicketFilter = { field: "status", op: "eq", value: "todo" };
    expect(await search("zebra")).toEqual(["T-1"]);
    expect(await search("zebra", { filters: [todo] })).toEqual([]);
    expect(await search("giraffe")).toEqual(["T-2"]);
    expect(await search("equal")).toEqual(["T-3", "T-4"]);
    expect(await search("equal", { limit: 1 })).toEqual(["T-3"]);
    for (const limit of [0, -1, 1.5, Number.NaN, "3" as unknown as number]) await fails(tickets.search("equal", { limit }), "usage");
    expect((await tickets.search("zebra")).hits).toEqual([
      { key: "T-1", title: "Closed", status: "done", statusCategory: "done", assignee: "", rank: null, field: "comments", snippet: "zebra" },
    ]);
  });

  it("quote the text around the match", async () => {
    const { tickets } = await searching({ "T-1": titled("Long", { description: `${"word ".repeat(100)}\nthe Zebrás here ${"word ".repeat(100)}\n` }) });
    const [{ field, snippet }] = (await tickets.search("zebra")).hits;
    expect(field).toBe("description");
    expect(snippet).toMatch(/^…word .*the Zebrás here word .*…$/);
    expect(snippet.length).toBeLessThan(210);
  });

  it("show one line of whole characters, with an ellipsis where text was left out (B17)", async () => {
    // The match stands at 0, so the cut is at 200 characters.
    const long = (end: string) => `zebra ${"x".repeat(194 - 1)}${end}`;
    const family = "👨\u200d👩\u200d👧";
    const { tickets } = await searching({
      "T-1": titled("Deep", { description: `${"word ".repeat(120)}\n\n\tthe\t\tzebra\n\n1 here\n${"word ".repeat(100)}\n` }),
      "T-2": titled("Short", { comments: comment("zebra") }),
      "T-3": titled("Fits", { comments: comment(long("y")) }),
      "T-4": titled("One more", { comments: comment(long("yz")) }),
      "T-5": titled("Emoji", { comments: comment(long("😀 more")) }),
      "T-6": titled("Family", { comments: comment(long(`${family} more`)) }),
      "T-7": titled("Whole emoji", { comments: comment(`zebra ${"x".repeat(192)}😀 more`) }),
    });
    const hits = Object.fromEntries((await tickets.search("zebra")).hits.map((h) => [h.key, h]));
    expect(hits["T-1"].field).toBe("description");
    expect(hits["T-1"].snippet).toMatch(/^…word .*word the zebra 1 here word .*…$/);
    expect(hits["T-2"].snippet).toBe("zebra");
    expect(hits["T-3"].snippet).toBe(long("y"));
    expect(hits["T-3"].snippet).toHaveLength(200);
    expect(hits["T-4"].snippet).toBe(`${long("y")}…`);
    expect(hits["T-5"].snippet).toBe(`${long("")}…`);
    expect(hits["T-6"].snippet).toBe(`${long("")}…`);
    expect(hits["T-7"].snippet).toBe(`zebra ${"x".repeat(192)}😀…`);
    expect((await tickets.search("T-4")).hits[0]).toMatchObject({ key: "T-4", field: "title", snippet: "One more" });
  });

  it("keep the match when the character at the cut starts with it", async () => {
    const match = `a${"\u0301".repeat(150)}`;
    const { tickets } = await searching({ "T-1": titled("Marks", { description: `${"x ".repeat(30)}${match} end\n` }) });
    const [{ field, snippet }] = (await tickets.search("a")).hits;
    expect([field, snippet]).toEqual(["description", `…${match} end`]);
  });

  it("start at a whole character too", async () => {
    // The match stands inside the character `क्ष`.
    const marks = `क्ष${"\u0301".repeat(150)}`;
    const unbroken = "-".repeat(80);
    const { tickets } = await searching({
      "T-1": titled("Marks", { description: `${"x ".repeat(30)}${marks} end\n` }),
      "T-2": titled("No space before", { description: `${unbroken}क्ष end\n` }),
    });
    const snippets = Object.fromEntries((await tickets.search("ष")).hits.map((h) => [h.key, h.snippet]));
    expect(snippets).toEqual({ "T-1": `…${marks} end`, "T-2": "…क्ष end" });
  });

  it("fill the page past everything a filter removes", async () => {
    const seeds = Object.fromEntries(Array.from({ length: 600 }, (_, i) => [`T-${i + 1}`, titled("same words", { status: i < 100 ? "in-review" : "todo" })]));
    const { search } = await searching(seeds);
    expect(await search("same words", { filters: [{ field: "status", op: "eq", value: "in-review" }], limit: 50 })).toHaveLength(50);
    expect(await search("words", { limit: 1000 })).toHaveLength(600);
  });

  it("are the same for every caller", async () => {
    const { world, search } = await searching(Object.fromEntries(Array.from({ length: 30 }, (_, i) => [`T-${i + 1}`, titled(`common text ${i % 3}`)])));
    const other = (await (await world.open()).search("common text 1")).hits.map((h) => h.key);
    expect(await search("common text 1")).toEqual(other);
  });
});

describe("damage and config (S7, S9)", () => {
  it("leaves out a ticket that cannot be read, by name", async () => {
    const { world, tickets } = await searching({ "T-3": titled("zebra one"), "T-4": titled("zebra two") });
    world.replace("tickets/T-3/ticket.md", "status: todo", "<<<<<<< HEAD\nstatus: todo\n=======\nstatus: done\n>>>>>>> x");
    const { hits, warnings } = await tickets.search("zebra");
    expect(hits.map((h) => h.key)).toEqual(["T-4"]);
    expect(warnings).toEqual([{ code: "ticket-unreadable", message: expect.any(String), key: "T-3", reason: expect.stringContaining("conflict") }]);
  });

  it.each<[string, (w: World) => void, string, string]>([
    ["no YAML", (w) => w.write("tickets/config.yaml", "a: ["), "config-unparseable", "tickets/config.yaml"],
    ["a missing schema", (w) => w.git("rm", "-qf", "tickets/.schema/config.json"), "config-schema-unusable", "tickets/.schema/config.json"],
    ["a schema the format refuses", (w) => w.editSchema("config", (s) => (s.additionalProperties = true)), "config-schema-unusable", "tickets/.schema/config.json"],
    ["a config its schema refuses", (w) => w.editConfig((c) => (c.extra = 1)), "config-invalid", "tickets/config.yaml"],
    ["a factor out of range", (w) => w.editConfig((c) => (c.search_weights[0].factor = 1.5)), "config-invalid", "tickets/config.yaml"],
  ])("stops on %s", async (_name, damage, cause, file) => {
    const { world, tickets } = await searching({ "T-1": titled("zebra") });
    damage(world);
    const { details } = await fails(tickets.search("zebra"), "validation-failed");
    expect(details.cause).toBe(cause);
    expect(details.diagnostics?.[0].file).toBe(file);
  });

  it("finds ticket text only", async () => {
    const { world, search } = await searching({ "T-1": titled("nothing", { comments: comment("plain") }) });
    world.write("tickets/AGENTS.md", `${world.read("tickets/AGENTS.md")}\nzebra\n`);
    world.write("tickets/T-1/attachments/a-AAAAAA-x.md", "zebra");
    world.write("tickets/notes/ticket.md", world.read("tickets/T-1/ticket.md").replace("nothing", "zebra"));
    world.write("zebra.md", "zebra");
    expect(await search("zebra")).toEqual([]);
    // Neither is who wrote a comment, or when.
    expect(await search("Anna")).toEqual([]);
    expect(await search("plain")).toEqual(["T-1"]);
  });

  it("takes the filters of list, with their warnings", async () => {
    const { tickets } = await searching({ "T-1": titled("zebra", { static: { priority: "High" }, comments: comment("x") }), "T-2": titled("zebra") });
    const { hits, warnings } = await tickets.search("zebra", { filters: [{ field: "priority", op: "eq", value: "High" }, { field: "has_comments", op: "eq", value: true }, { field: "assignee", op: "in", value: ["anna", "levente"] }] });
    expect(hits).toEqual([]);
    expect(warnings.map((w) => w.code)).toEqual(["filter-renamed", "filter-renamed"]);
    expect((await fails(tickets.search("zebra", { filters: [{ field: "status", op: "gte", value: "todo" }] }), "usage")).details.field).toBe("status");
  });
});
