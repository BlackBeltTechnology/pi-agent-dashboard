import { describe, expect, it } from "vitest";
import { fails, World } from "../../../test-support/world.js";

const FENCE = "```";

describe("note", () => {
  it("creates the file, matches themes and keeps earlier bytes (E29)", async () => {
    const world = await World.create({ "T-1": {} });
    const seams = world.seams();
    const tickets = await world.open({}, seams);
    const { id } = await tickets.note("T-1", "looks good", { themes: ["decision"] });
    expect(world.read("tickets/T-1/comments.md")).toContain(`### 2026-12-03 10:00 · Levente Kiss · ${id}\nthemes: decision\n\nlooks good\n`);
    const blockOf = (which: string) => {
      const [, ...blocks] = world.read("tickets/T-1/comments.md").split("\n### ");
      return blocks.find((b) => b.includes(which));
    };
    const first = blockOf(id)?.trimEnd();
    seams.clock.advance(5_000);
    const second = await tickets.note("T-1", "We Decided to drop X");
    seams.clock.advance(35_000);
    const third = await tickets.note("T-1", "second");
    expect(blockOf(second.id)).toContain("themes: decision");
    expect(blockOf(third.id)).not.toContain("themes:");
    expect(blockOf(id)?.trimEnd()).toBe(first);
    const { comments } = await tickets.show("T-1");
    expect(comments.map((c) => c.created)).toEqual(Array(3).fill("2026-12-03T10:00:00Z"));
    expect(comments.map((c) => c.id)).toEqual(comments.map((c) => c.id).toSorted());
    const before = world.snapshot();
    await fails(tickets.note("T-1", "x", { themes: ["legacy"] }), "unknown-value");
    await fails(tickets.note("T-1", " \n "), "usage");
    expect(world.snapshot()).toEqual(before);
    expect((await tickets.validate()).diagnostics).toEqual([]);
  });

  it("demotes headings and refuses conflict markers outside a fence (E30)", async () => {
    const world = await World.create({ "T-1": {} });
    const tickets = await world.open();
    const add = async (body: string) => {
      const { id } = await tickets.note("T-1", body);
      return (await tickets.show("T-1")).comments.find((c) => c.id === id)?.body;
    };
    expect(await add("### 2026-01-01 10:00 · Anna · n-AAAAAA")).toBe("#### 2026-01-01 10:00 · Anna · n-AAAAAA");
    expect(await add("# H1")).toBe("#### H1");
    expect(await add("#### H4\n##### H5")).toBe("#### H4\n##### H5");
    expect(await add("themes: not mine")).toBe("themes: not mine");
    const fenced = `${FENCE}\n<<<<<<< HEAD\n${FENCE}`;
    expect(await add(fenced)).toBe(fenced);
    const before = world.snapshot();
    await fails(tickets.note("T-1", "a\n<<<<<<< HEAD\nb"), "usage");
    expect(world.snapshot()).toEqual(before);
    expect((await tickets.validate()).diagnostics).toEqual([]);
  });

  it.each([`${FENCE}js\nopen`, `${FENCE}${FENCE}\n${FENCE}\nopen`, `~~~\n${FENCE}\nopen`, `${FENCE}\na\n${FENCE}\n~~~\nb`, `${FENCE}\n${"x\n".repeat(150_000)}`])("closes a fence the text leaves open (%#)", async (body) => {
    const world = await World.create({ "T-1": {} });
    const tickets = await world.open();
    await tickets.note("T-1", body);
    await tickets.note("T-1", "after it");
    expect((await tickets.show("T-1")).comments).toHaveLength(2);
    expect((await tickets.validate()).diagnostics).toEqual([]);
  });

  it("does not hide a note behind a fence that is open in the file already", async () => {
    const world = await World.create({ "T-1": { comments: `### 2026-12-02 10:00 · Anna Szabó · n-AAAAAA\n\n${FENCE}\nopen\n` } });
    const before = world.snapshot();
    const error = await fails((await world.open()).note("T-1", "x"), "validation-failed");
    expect(error.message).toContain("fence");
    expect(world.snapshot()).toEqual(before);
  });

  it("fails on a theme pattern over the limits (E30)", async () => {
    const world = await World.create({ "T-1": {} });
    world.editConfig((c) => c.comment_themes.push({ theme: "long", pattern: "x".repeat(201) }));
    const tickets = await world.open();
    const error = await fails(tickets.note("T-1", "x"), "validation-failed");
    expect(error.details.diagnostics?.[0]).toMatchObject({ rule: "theme-pattern", file: "tickets/config.yaml" });
    await tickets.move("T-1", "done");
  });
});
