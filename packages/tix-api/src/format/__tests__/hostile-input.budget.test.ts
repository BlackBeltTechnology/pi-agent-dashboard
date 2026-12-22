import { describe, expect, it, vi } from "vitest";
import { stringify } from "yaml";
import { check, config, create, edit, eventId, events, type Files, type Json, random, ref, regenerateAll, rules, schema, shuffle, text, tree } from "./helpers/fixture.js";
import { syntheticTree } from "./helpers/synthetic.js";

/** "The check of any single file SHALL return within 1 s on the CI runner, whatever its content." */
const FILE_BUDGET_MS = 1000;
const TREE_BUDGET_MS = 60_000;
const TICKET = "tickets/T-1/ticket.md";
const EVENTS = "tickets/T-1/events.jsonl";
const MIB = 1024 * 1024;

function timed(files: Files, options?: Parameters<typeof check>[1]) {
  const start = performance.now();
  const found = check(files, options);
  return { found, ms: performance.now() - start };
}
/** One warm-up check of a small tree, so the first case does not pay for compiling the schemas. */
check(tree());

describe("one hostile file (P2, P3, P14)", () => {
  const frontmatter = (lines: string) => edit(tree(), TICKET, "\n---\n#", `\n${lines}\n---\n#`);
  const deep = (open: string, close: string, n: number) => open.repeat(n) + close.repeat(n);
  const badSchema = () => {
    const s = JSON.stringify({ ...schema("ticket"), pattern: "(a+)+$", $ref: "https://evil.example/x" });
    const n = Math.floor((7.9 * MIB - s.length) / 12);
    return s.replace(/}$/, `,"x":${deep('{"x":', "}", n)}}`.replace('{"x":}', "{}"));
  };
  it.each<[string, () => Files, string]>([
    ["a 1 MiB frontmatter block", () => frontmatter(`x: ${"a".repeat(MIB)}`), "size-limit"],
    ["an alias bomb", () => frontmatter(Array.from({ length: 9 }, (_, i) => `a${i}: &a${i} [${Array(9).fill(i ? `*a${i - 1}` : "x").join(", ")}]`).join("\n")), "yaml-profile"],
    ["10,000 nested lists", () => frontmatter(`x: ${deep("[", "]", 10_000)}`), "yaml-profile"],
    ["64 KiB of keys", () => frontmatter(Array.from({ length: 6000 }, (_, i) => `k${i}: 1`).join("\n")), "schema-unknown-key"],
    ["64 KiB of list items", () => frontmatter(`x:\n${"  - 'a\n".repeat(7000)}`), "yaml-profile"],
    ["8 MiB of headings", () => tree().set("tickets/T-1/comments.md", `---\nschema: comments\nkey: T-1\n---\n# Comments on T-1\n${"### x · ".repeat(120)}\n`.repeat(1).padEnd(7 * MIB, "### x\n")), "comment-heading-invalid"],
    ["a comment heading of 7 MiB", () => tree().set("tickets/T-1/comments.md", `---\nschema: comments\nkey: T-1\n---\n# Comments on T-1\n### 2026-01-01 10:00 · ${" · ".repeat((7 * MIB) / 4)}\n`), "comment-heading-invalid"],
    ["an attachment row of 7 MiB", () => tree().set("tickets/T-1/attachments.md", `---\nschema: attachments\nkey: T-1\n---\n\n| id | file | location | size | type | sha256 | author | created |\n|---|---|---|---|---|---|---|---|\n${"| a ".repeat((7 * MIB) / 4)}|\n`), "attachment-row"],
    ["a deeply nested schema with a pattern", () => tree().set("tickets/.schema/ticket.json", badSchema()), "meta-schema"],
    ["a wide schema", () => tree().set("tickets/.schema/ticket.json", JSON.stringify({ ...schema("ticket"), x: Array.from({ length: 700_000 }, (_, i) => i) })), "meta-schema"],
    ["a nested config.yaml", () => tree().set("tickets/config.yaml", `a: ${deep("[", "]", 10_000)}`), "frontmatter-parse"],
    ["a wide map in config.yaml", () => tree().set("tickets/config.yaml", Array.from({ length: 11_000 }, (_, i) => `k${i}: v`).join("\n")), "schema-unknown-key"],
    ["a config.yaml of 7 MiB", () => tree().set("tickets/config.yaml", "k: v\n".repeat((7 * MIB) / 5)), "size-limit"],
    ["a flow list in .frontmatter.yaml", () => tree().set("tickets/.frontmatter.yaml", `rules: [${"x,".repeat(65_000)}]`), "schema-value"],
    ["many rules in .frontmatter.yaml", () => tree().set("tickets/.frontmatter.yaml", `root: tickets\nclosed: true\nrules:\n${Array.from({ length: 2500 }, (_, i) => `  - {glob: "**/*a*a*a*${i}*.md", schema: x}\n`).join("")}`), "schema-unbound"],
    ["a 1 MiB folder name", () => tree().set(`tickets/${"A".repeat(MIB)}-1/ticket.md`, "x"), "key-invalid"],
    ["a 1 MiB comment id", () => tree().set("tickets/T-1/comments.md", `---\nschema: comments\nkey: T-1\n---\n# Comments on T-1\n\n### 2026-01-01 10:00 · Ann · c-${"1".repeat(MIB)}\n`), "comment-heading-invalid"],
  ])("returns an error for %s within 1 s", { timeout: 60_000 }, (_name, build, rule) => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    const files = build();
    const samples = Array.from({ length: 5 }, () => timed(files));
    expect(rules(samples[0].found)).toContain(rule);
    expect(Math.max(...samples.map((s) => s.ms))).toBeLessThanOrEqual(FILE_BUDGET_MS);
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});

describe("one events.jsonl just under 8 MiB (P4)", () => {
  const assign = (i: number, id = eventId(i + 10), assignee = "Jane Doe") => ({ op: "assign", id, assignee, ts: `2026-11-02T10:00:00.${String(i % 1000).padStart(3, "0")}Z`, actor: "Jane Doe" });
  const next = random(1);
  const files = (list: Json[]) => {
    const out = tree();
    return out.set(EVENTS, text(out, EVENTS) + events(...list));
  };
  const N = 40_000;
  const make = {
    distinct: (n: number) => files(shuffle(Array.from({ length: n }, (_, i) => assign(i)), next)),
    identical: (n: number) => files(Array.from({ length: n }, () => assign(1, "7K2M9P"))),
    colliding: (n: number) => files(Array.from({ length: n }, (_, i) => assign(i, eventId(10 + (i % (n / 2))), `P${i}`))),
  };
  it.each(Object.entries(make))("checks %s events within 1 s and without quadratic growth", { timeout: 60_000 }, (_name, build) => {
    const [half, full] = [build(N / 2), build(N)];
    expect(Buffer.byteLength(text(full, EVENTS))).toBeLessThan(8 * MIB);
    const best = (f: Files) => Math.min(...Array.from({ length: 4 }, () => timed(f).ms));
    const [small, large] = [best(half), best(full)];
    expect(large).toBeLessThanOrEqual(FILE_BUDGET_MS);
    expect(large / small).toBeLessThanOrEqual(2.5);
  });
});

it("resolves 1,000 former names over 10,000 events within 2 s (P10)", { timeout: 60_000 }, () => {
  const names = Array.from({ length: 1000 }, (_, i) => `old-${i}`);
  const cfg = config((c) => (c.workflow.states[2] = { name: "in-progress", formerly: names }));
  const list = [create(), ...Array.from({ length: 10_000 }, (_, i) => ({ op: "move", from: names[i % 1000], to: names[(i + 1) % 1000] }))];
  const files = tree({ config: cfg, tickets: { "T-1": { events: list } } });
  const { found, ms } = timed(files);
  expect(found).toEqual([]);
  expect(ms).toBeLessThanOrEqual(2000);
});

describe("6,320 tickets within 60 s", () => {
  it("with links, a long history, a base and a merge base (P1, P5, P6)", { timeout: 600_000 }, () => {
    const files = syntheticTree({ links: 5, longHistory: 1000 });
    const linked = text(files, "tickets/JNG-1/events.jsonl");
    expect(linked.split("\n").length).toBeGreaterThan(1000);
    const { found, ms } = timed(files, { base: ref(files), mergeBase: ref(files) });
    expect(found).toEqual([]);
    expect(ms).toBeLessThanOrEqual(TREE_BUDGET_MS);
  });

  it("with every state renamed three times and one priority to fix everywhere (P15)", { timeout: 600_000 }, () => {
    const states: string[] = config().workflow.states;
    const old = (state: string, n: number) => `${state}-v${n}`;
    const used = ["todo", "in-progress", "in-review", "done"].flatMap((s, i) => (i % 2 ? [s] : [old(s, 1)]));
    const before = config((c) => {
      c.workflow.states = states.map((s) => ({ name: old(s, 3), formerly: [old(s, 1), old(s, 2), s] }));
      for (const key of ["category", "labels"]) c.workflow[key] = Object.fromEntries(states.map((s) => [old(s, 3), c.workflow[key][s]]));
      Object.assign(c.workflow, { initial: old("todo", 3), start: old("in-progress", 3), ready: old("todo", 3) });
    });
    const after = structuredClone(before);
    after.workflow.states.push({ name: "gone", retired: true }, { name: "lost", retired: true });
    Object.assign(after.workflow.category, { gone: "in-progress", lost: "done" });
    after.priorities[1] = { name: "P1", formerly: ["High"] };
    const base = syntheticTree({ config: before, states: used });
    const head = regenerateAll(new Map(base).set("tickets/config.yaml", stringify(after)));
    const { found, ms } = timed(head, { base: ref(base) });
    expect(ms).toBeLessThanOrEqual(TREE_BUDGET_MS);
    expect(found).toHaveLength(6320);
    expect(new Set(rules(found))).toEqual(new Set(["name-former"]));
  });
});
