import { mkdirSync, renameSync, symlinkSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { fails, type Seed, World } from "../../../test-support/world.js";
import { nodeFs } from "../seams.js";

const comment = (n: number, text = `Text ${n}.`): string => `### 2026-12-02 10:${String(n).padStart(2, "0")} · Anna Szabó · c-${n}\n\n${text}\n`;
const LINE = `${"x".repeat(99)}\n`;

async function previewed(seed: Seed) {
  const world = await World.create({ "T-1": seed }, { origin: false });
  const seams = world.seams();
  const tickets = await world.open({ identity: undefined }, seams);
  const result = await tickets.preview("T-1");
  expect(seams.reads.filter((path) => path.endsWith("events.jsonl"))).toEqual([]);
  return { ...result, full: await tickets.show("T-1") };
}
const described = async (description: string) => {
  const { show, partial, full } = await previewed({ description: `${description}\n` });
  expect(full.description).toBe(description);
  return { text: show.description, cut: partial.description };
};

describe("preview (B11)", () => {
  it("leaves a short ticket whole", async () => {
    const { show, partial, full } = await previewed({
      description: "First.\n\nSecond.\n",
      links: { blocks: ["T-2", { key: "ABC-7", url: "https://example.com/ABC-7" }], child: ["T-3"], parent: ["T-4"] },
      comments: `${comment(1)}\n### 2026-12-02 11:00 · Levente Kiss · c-2\nthemes: decision\n\nWe decided.\n`,
    });
    expect(show.description).toBe(full.description);
    expect(show.comments).toEqual(full.comments);
    expect(show.relations).toEqual([
      { rel: "parent", key: "T-4" },
      { rel: "child", key: "T-3" },
      { rel: "blocks", key: "ABC-7", url: "https://example.com/ABC-7" },
      { rel: "blocks", key: "T-2" },
    ]);
    expect(show.relations).toEqual(expect.arrayContaining(full.relations));
    expect(partial).toEqual({ comments: { shown: 2, total: 2 }, omitted: ["history", "changes", "prs", "commits", "attachments"] });
  });

  it("gives every relation its own address, as show does", async () => {
    const at = (key: string, path: string) => ({ key, url: `https://example.com/${path}/${key}` });
    const { show, full } = await previewed({
      links: { parent: [at("MY_PROJ-7", "a")], child: [at("MY_PROJ-8", "b"), "T-3"], blocks: [at("ABC-1", "c"), "T-2"], relates_to: [at("ABC-1", "d")] },
      events: [{ op: "link", commit: "judo@3f2c1d0", url: "https://github.com/o/judo/commit/3f2c1d0" }],
    });
    const sorted = (list: typeof show.relations) => list.toSorted((a, b) => `${a.rel} ${a.key}`.localeCompare(`${b.rel} ${b.key}`));
    expect(sorted(show.relations)).toEqual(sorted(full.relations));
    expect(show.relations.filter((r) => r.url)).toHaveLength(4);
  });

  it("cuts a description at a line break before 16,000 characters", async () => {
    const lines = LINE.repeat(159);
    const fits = `${lines}${"y".repeat(99)}`;
    expect(await described(fits)).toEqual({ text: fits, cut: undefined });
    expect(await described(`${fits}\nz`)).toEqual({ text: fits, cut: { shown: 15_999, total: 16_001 } });
    expect((await described("a".repeat(16_000))).cut).toBeUndefined();
  });

  it("cuts a single line at 16,000, between two characters", async () => {
    expect(await described("a".repeat(16_001))).toEqual({ text: "a".repeat(16_000), cut: { shown: 16_000, total: 16_001 } });
    expect(await described(`${"a".repeat(15_999)}😀`)).toEqual({ text: "a".repeat(15_999), cut: { shown: 15_999, total: 16_001 } });
  });

  it("closes a code fence the cut leaves open, within the limit", async () => {
    const { text, cut } = await described(`Before\n~~~~js\n${LINE.repeat(200)}~~~~\nAfter`);
    expect(text.endsWith(`${"x".repeat(99)}\n~~~~`)).toBe(true);
    expect(text.length).toBeLessThanOrEqual(16_000);
    expect(cut).toEqual({ shown: text.length - 5, total: 20_024 });
    // The cut at 15,999 has no room for the closing line.
    const tight = await described(`\`\`\`\n${LINE.repeat(158)}${"y".repeat(95)}\n${"z".repeat(99)}\n${LINE.repeat(3)}\`\`\``);
    expect(tight.text.endsWith("\n```")).toBe(true);
    expect(tight.text.length).toBeLessThanOrEqual(16_000);
  });

  it("shows the latest 20 comments", async () => {
    const twenty = await previewed({ comments: Array.from({ length: 20 }, (_, i) => comment(i + 1)).join("\n") });
    expect(twenty.partial.comments).toEqual({ shown: 20, total: 20 });
    const { show, partial, full } = await previewed({ description: `${`${"d".repeat(99)}\n`.repeat(291)}${"d".repeat(16)}\n`, comments: Array.from({ length: 25 }, (_, i) => comment(i + 1)).join("\n") });
    expect(show.comments).toEqual(full.comments.slice(5));
    expect(partial).toMatchObject({ description: { shown: 15_999, total: 29_116 }, comments: { shown: 20, total: 25 } });
  });

  it("cuts and marks a long comment", async () => {
    const [short, long] = ["a".repeat(3_999), LINE.repeat(90).trimEnd()];
    const { show } = await previewed({ comments: `${comment(1, short)}\n${comment(2, long)}\n${comment(3, `\`\`\`\n${long}\n\`\`\``)}` });
    expect(show.comments[0].body).toBe(short);
    expect(show.comments[0]).not.toHaveProperty("shortened");
    expect(show.comments[1]).toMatchObject({ body: LINE.repeat(40).trimEnd(), shortened: true });
    expect(show.comments[2].body.endsWith("\n```")).toBe(true);
    expect(show.comments[2].body.length).toBeLessThanOrEqual(4_000);
  });
});

describe("preview of a ticket that cannot be shown (B12)", () => {
  it("knows no ticket without a folder, and no foreign key", async () => {
    const world = await World.create({ "T-1": {} }, { origin: false });
    const tickets = await world.open();
    await fails(tickets.preview("T-2"), "unknown-key");
    await fails(tickets.preview("../T-1"), "usage");
  });

  it("opens nothing behind a symlink", async () => {
    const world = await World.create({ "T-1": {} }, { origin: false });
    const outside = join(world.base, "outside");
    mkdirSync(outside);
    renameSync(world.path("tickets/T-1/ticket.md"), join(outside, "ticket.md"));
    symlinkSync(join(outside, "ticket.md"), world.path("tickets/T-1/ticket.md"));
    const seams = world.seams();
    await fails((await world.open({}, seams)).preview("T-1"), "validation-failed");
    expect(seams.reads.filter((path) => path.endsWith("ticket.md"))).toEqual([]);
  });

  it("quotes nothing of a damaged file, which it reads twice", async () => {
    const world = await World.create({ "T-1": {} }, { origin: false });
    const path = "tickets/T-1/ticket.md";
    const whole = world.read(path);
    world.replace(path, "title: ", "title: hunter2: ");
    const seams = world.seams();
    const error = await fails((await world.open({}, seams)).preview("T-1"), "validation-failed");
    expect(error.details.diagnostics).toEqual([expect.objectContaining({ file: path, rule: "yaml-profile", line: expect.any(Number) })]);
    expect(JSON.stringify([error.message, error.details])).not.toContain("hunter2");

    world.write(path, whole);
    let reads = 0;
    const torn = world.seams({ fs: { read: (p) => (p.endsWith(path) && ++reads === 1 ? nodeFs.read(p).subarray(0, 30) : nodeFs.read(p)) } });
    expect((await (await world.open({}, torn)).preview("T-1")).show.description).toBe("Text.");
    expect(reads).toBe(2);
  });
});
