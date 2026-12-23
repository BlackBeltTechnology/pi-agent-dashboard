import { describe, expect, it, vi } from "vitest";
import { stringify } from "yaml";
import { checkTree, evaluateCondition } from "../index.js";
import { adapter, check, config, create, edit, eventId, events, type Files, type Json, random, ref, regenerateAll, rules, schema, shuffle, text, tree } from "./helpers/fixture.js";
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
  const inConfig = (content: string) => tree().set("tickets/config.yaml", content);
  const HEADER = "| id | file | location | size | type | sha256 | author | created |\n|---|---|---|---|---|---|---|---|\n";
  const commented = (body: string, author = "Ann") => `---\nschema: comments\nkey: T-1\n---\n# Comments on T-1\n\n### 2026-01-01 10:00 · ${author} · c-1\n${body}\n`;
  const withTicketSchema = (change: (s: Json) => unknown, line = "zz: 1") => {
    const s = schema("ticket");
    change(s);
    return frontmatter(line).set("tickets/.schema/ticket.json", JSON.stringify(s));
  };
  const doubling = (levels: number) => Object.fromEntries(Array.from({ length: levels }, (_, i) => [`d${i}`, i ? { anyOf: [{ $ref: `#/$defs/d${i - 1}` }, { $ref: `#/$defs/d${i - 1}` }] } : { type: "string" }]));
  it.each<[string, () => Files, string]>([
    ["a 1 MiB frontmatter block", () => frontmatter(`x: ${"a".repeat(MIB)}`), "size-limit"],
    ["an alias bomb", () => frontmatter(Array.from({ length: 9 }, (_, i) => `a${i}: &a${i} [${Array(9).fill(i ? `*a${i - 1}` : "x").join(", ")}]`).join("\n")), "yaml-profile"],
    ["10,000 nested lists", () => frontmatter(`x: ${deep("[", "]", 10_000)}`), "yaml-profile"],
    ["64 KiB of keys", () => frontmatter(Array.from({ length: 6000 }, (_, i) => `k${i}: 1`).join("\n")), "schema-unknown-key"],
    ["64 KiB of list items", () => frontmatter(`x:\n${"  - 'a\n".repeat(7000)}`), "yaml-profile"],
    ["8 MiB of headings", () => tree().set("tickets/T-1/comments.md", `---\nschema: comments\nkey: T-1\n---\n# Comments on T-1\n${"### x · ".repeat(120)}\n`.repeat(1).padEnd(7 * MIB, "### x\n")), "comment-heading-invalid"],
    ["a comment heading of 7 MiB", () => tree().set("tickets/T-1/comments.md", `---\nschema: comments\nkey: T-1\n---\n# Comments on T-1\n### 2026-01-01 10:00 · ${" · ".repeat((7 * MIB) / 4)}\n`), "comment-heading-invalid"],
    ["an attachment row of 7 MiB", () => tree().set("tickets/T-1/attachments.md", `---\nschema: attachments\nkey: T-1\n---\n\n| id | file | location | size | type | sha256 | author | created |\n|---|---|---|---|---|---|---|---|\n${"| a ".repeat((7 * MIB) / 4)}|\n`), "attachment-row"],
    ["a deeply nested schema", () => tree().set("tickets/.schema/ticket.json", deep('{"x":', "}", 9000).replace('{"x":}', "{}")), "meta-schema"],
    ["a schema of 7 MiB", () => tree().set("tickets/.schema/ticket.json", JSON.stringify(Array.from({ length: 700_000 }, (_, i) => i))), "size-limit"],
    ["a wide schema", () => withTicketSchema((s) => Object.assign(s.properties, Object.fromEntries(Array.from({ length: 1500 }, (_, i) => [`p${i}`, { type: "string" }])))), "schema-unknown-key"],
    ["a schema doubling at every level", () => withTicketSchema((s) => (s.$defs = doubling(27))), "meta-schema"],
    ["a circular schema", () => withTicketSchema((s) => (s.properties.x = { $ref: "#/properties/x" })), "meta-schema"],
    ["many branches over many items", () => withTicketSchema((s) => (s.properties.x = { type: "array", items: { anyOf: Array.from({ length: 50 }, () => ({ type: "integer" })) } }), `x: [${"a, ".repeat(18_000)}a]`), "schema-value"],
    ["nested branches over many items", () => withTicketSchema((s) => (s.properties.x = { type: "array", items: { anyOf: [...Array.from({ length: 30 }, () => ({ anyOf: Array.from({ length: 28 }, () => ({ type: "integer" })) })), { type: "string" }] } }), `x: [${"a,".repeat(30_000)}a]`), "meta-schema"],
    ["as many branches as allowed over many items", () => withTicketSchema((s) => (s.properties.x = { type: "array", items: { anyOf: Array.from({ length: 4 }, () => ({ anyOf: Array.from({ length: 15 }, () => ({ type: "integer" })) })) } }), `x: [${"a,".repeat(30_000)}a]`), "schema-value"],
    ["a pattern hidden in examples", () => withTicketSchema((s) => Object.assign(s.properties, { yy: { type: "string", examples: [{ type: "string", pattern: "^(a+)+$" }] }, zz: { $ref: "#/properties/yy/examples/0" } }), `zz: ${"a".repeat(28)}!`), "meta-schema"],
    ["a theme of compatibility marks", () => tree().set("tickets/T-1/comments.md", commented(`themes: x${`${"\u0301".repeat(30)}\uFF9E`.repeat(120_000)}`)), "schema-missing-key"],
    ["a nested config.yaml", () => inConfig(`a: ${deep("[", "]", 10_000)}`), "frontmatter-parse"],
    ["nested keys", () => inConfig(`${"? ".repeat(40)}a`), "yaml-profile"],
    ["stray brackets", () => inConfig(`a: ${"]".repeat(65_000)}`), "frontmatter-parse"],
    ["a wide map in config.yaml", () => inConfig(Array.from({ length: 5700 }, (_, i) => `k${i}: v`).join("\n")), "schema-unknown-key"],
    ["wrong items in config.yaml", () => inConfig(`types: [${"1,".repeat(32_000)}]`), "schema-missing-key"],
    ["a config.yaml of 7 MiB", () => inConfig("k: v\n".repeat((7 * MIB) / 5)), "size-limit"],
    ["a flow list in .frontmatter.yaml", () => tree().set("tickets/.frontmatter.yaml", `rules: [${"x,".repeat(32_000)}]`), "schema-value"],
    ["many rules in .frontmatter.yaml", () => tree().set("tickets/.frontmatter.yaml", `root: tickets\nclosed: true\nrules:\n${Array.from({ length: 1500 }, (_, i) => `  - {glob: "**/*a*a*${i}*.md", schema: x}\n`).join("")}`), "schema-unbound"],
    ["8 MiB of blank event lines", () => tree().set(EVENTS, "\n".repeat(7.9 * MIB)), "event-parse"],
    ["8 MiB of broken event lines", () => tree().set(EVENTS, "x\n".repeat(3.9 * MIB)), "event-parse"],
    ["8 MiB of invalid UTF-8 lines", () => tree().set(EVENTS, new Uint8Array(7.9 * MIB).map((_, i) => (i % 2 ? 10 : 0xff))), "event-parse"],
    ["8 MiB of blank attachment lines", () => tree().set("tickets/T-1/attachments.md", `---\nschema: attachments\nkey: T-1\n---\n${HEADER}${"\n".repeat(7.9 * MIB)}`), "schema-missing-key"],
    ["a theme of combining marks", () => tree().set("tickets/T-1/comments.md", commented(`themes: ${"\u0301".repeat(3.9 * MIB)}`)), "schema-missing-key"],
    ["a percent-encoded reference", () => withTicketSchema((s) => Object.assign(s, { $defs: { a: { anyOf: [{ $ref: "#/%24defs/a" }] } } })), "meta-schema"],
    ["a fence run before a line separator", () => tree().set("tickets/T-1/comments.md", commented(`${"`".repeat(7 * MIB)}\u2028`)), "schema-missing-key"],
    ["quotes inside a theme", () => tree().set("tickets/T-1/comments.md", commented(`themes: a${"'".repeat(4 * MIB)}b`)), "schema-missing-key"],
    ["combining marks in an author", () => tree().set("tickets/T-1/comments.md", commented("x", "\u0301\u0316".repeat(200_000))), "schema-missing-key"],
    ["a digit run in an attachment row", () => tree().set("tickets/T-1/attachments.md", `---\nschema: attachments\nkey: T-1\n---\n\n${HEADER}| 1 | a | https://x.example | ${"1".repeat(7 * MIB)} | a | | a | 2026-01-01T10:00:00Z |\n`), "attachment-row"],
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

it("does not list every directory of long change paths", { timeout: 60_000 }, () => {
  const long = Array.from({ length: 1000 }, (_, i) => `r${i}/openspec/changes/${"a/".repeat(2030)}f`);
  const files = tree();
  const a = adapter(files);
  const start = performance.now();
  expect(checkTree(a, [...files.keys(), ...long])).toEqual([]);
  expect(performance.now() - start).toBeLessThanOrEqual(FILE_BUDGET_MS);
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

it("compares 13,000 labels with 13,000 wanted ones within 1 s", () => {
  const labels = Array.from({ length: 13_000 }, (_, i) => `label-${i}`);
  const start = performance.now();
  expect(evaluateCondition({ labels }, { labels: { in: labels.map((l) => `x${l}`) } })).toBe(false);
  expect(performance.now() - start).toBeLessThanOrEqual(FILE_BUDGET_MS);
});
