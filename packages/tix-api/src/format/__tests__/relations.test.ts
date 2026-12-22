import { describe, expect, it } from "vitest";
import { checkTree } from "../index.js";
import { adapter, brief, check, config, create, type Event, type Files, type Json, link, rules, setKey, text, tree, unlink } from "./helpers/fixture.js";

const build = (tickets: Record<string, Event[]>, cfg?: Json, extra?: Record<string, string>): Files =>
  tree({ config: cfg, extra, tickets: Object.fromEntries(Object.entries(tickets).map(([k, list]) => [k, { events: [create(), ...list] }])) });
const file = (files: Files, path: string) => text(files, `tickets/${path}`);

describe("symmetric relations", () => {
  it("accepts a self-inverse pair and parent/child (E103, E104)", () => {
    expect(check(build({ "JNG-1": [link("relates_to", "JNG-2")], "JNG-2": [link("relates_to", "JNG-1")] }))).toEqual([]);
    const family = build({ "JNG-30": [link("parent", "JNG-1")], "JNG-1": [link("child", "JNG-30")] });
    expect(check(family)).toEqual([]);
    expect(file(family, "JNG-30/ticket.md")).toContain("parent: JNG-1\n");
    expect(file(family, "JNG-30/relations.md")).toContain("parent: JNG-1\n");
    expect(file(family, "JNG-1/relations.md")).toContain("children: [JNG-30]\n");
  });
  it("compares directions after a rename (E105)", () => {
    const cfg = config((c) => (c.relations[0] = { name: "precedes", inverse: "follows", formerly: ["blocks"], inverse_formerly: ["is_blocked_by"] }));
    const files = build({ "JNG-10": [link("blocks", "JNG-20")], "JNG-20": [link("follows", "JNG-10")] }, cfg);
    expect(check(files)).toEqual([]);
    expect(file(files, "JNG-10/relations.md")).toContain("precedes: [JNG-20]\n");
  });
  it("reports a one-sided pair (X21, X23)", () => {
    const half = check(build({ "JNG-10": [link("blocks", "JNG-20")], "JNG-20": [] }));
    expect(half).toMatchObject([{ rule: "relation-asymmetric", severity: "error" }]);
    expect(half[0].message).toMatch(/JNG-10.*JNG-20.*blocks/);
    expect(rules(check(build({ "JNG-10": [link("blocks", "JNG-20"), unlink("blocks", "JNG-20")], "JNG-20": [link("is_blocked_by", "JNG-10")] })))).toEqual(["relation-asymmetric"]);
  });
  it("takes parent from the events (X24)", () => {
    const files = build({ "JNG-3": [link("parent", "JNG-2")], "JNG-2": [link("child", "JNG-3")], "JNG-1": [] });
    const found = check(setKey(files, "tickets/JNG-3/ticket.md", "parent", "JNG-1"));
    expect(brief(found)).toEqual(["derived-mismatch JNG-3/ticket.md"]);
    expect(found[0].message).toMatch(/`parent`.*JNG-1.*JNG-2/);
  });
  it("rejects a self-link and allows parent cycles (X25)", () => {
    const cycle = (...keys: string[]) => Object.fromEntries(keys.map((k, i) => [k, [link("parent", keys[(i + 1) % keys.length]), link("child", keys[(i + keys.length - 1) % keys.length])]]));
    const files = build({ "JNG-10": [link("blocks", "JNG-10")], ...cycle("JNG-1", "JNG-2"), ...cycle("JNG-3", "JNG-4", "JNG-5") });
    expect(brief(check(files))).toEqual(["relation-self JNG-10/events.jsonl"]);
    expect(file(files, "JNG-5/ticket.md")).toContain("parent: JNG-3\n");
    expect(rules(check(build({ "JNG-1": [link("parent", "JNG-1")] })))).toEqual(["relation-self"]);
  });
});

describe("targets", () => {
  const url = (u: string) => ({ url: u });
  it("prefers the folder over the url for a local key (E106)", () => {
    const files = build({ "JNG-10": [link("blocks", "JNG-20", url("https://jira.x/JNG-20"))], "JNG-20": [link("is_blocked_by", "JNG-10")] });
    expect(check(files)).toEqual([]);
    expect(file(files, "JNG-10/relations.md")).toContain("| blocks | [JNG-20](../JNG-20/ticket.md) |");
  });
  it("links an external key by url and needs one (E107, X28)", () => {
    const files = build({ "JNG-10": [link("blocks", "OTHER-5", url("https://other.example/browse/OTHER-5"))] });
    expect(check(files)).toEqual([]);
    expect(file(files, "JNG-10/relations.md")).toMatch(/blocks: \[OTHER-5\]\n[\s\S]*\[OTHER-5\]\(https:\/\/other\.example\/browse\/OTHER-5\)/);
    expect(check(build({ "JNG-10": [link("blocks", "OTHER-5")] }))).toMatchObject([{ severity: "error", eventId: "000002" }]);
  });
  it("reports a missing local folder, as a warning with a url (E108, X26, X27)", () => {
    const old = config((c) => (c.local_prefixes = ["OLD"]));
    expect(check(build({ "JNG-10": [link("blocks", "OLD-7")] }, old))).toMatchObject([{ rule: "relation-target-missing", severity: "error" }]);
    const dangling = check(build({ "JNG-10": [link("blocks", "JNG-99999")] }));
    expect(dangling).toMatchObject([{ rule: "relation-target-missing", severity: "error" }]);
    expect(dangling[0].message).toContain("JNG-99999");
    const imported = build({ "JNG-10": [link("blocks", "JNG-500", { ...url("https://jira.x/JNG-500"), src: "jira" })] });
    expect(check(imported)).toMatchObject([{ rule: "relation-target-missing", severity: "warning" }]);
    expect(file(imported, "JNG-10/relations.md")).toContain("[JNG-500](../JNG-500/ticket.md)");
  });
  it("decides existence by the tracked list (X29)", () => {
    const files = build({ "JNG-10": [link("blocks", "JNG-20")] });
    files.set("tickets/jng-20/ticket.md", "x");
    const a = adapter(files);
    expect(rules(checkTree(a, [...files.keys()])).sort()).toEqual(["key-invalid", "relation-target-missing"]);
    expect([...a.log.reads, ...a.log.types].filter((p) => p.includes("JNG-20"))).toEqual([]);
  });
});

it("lists pull requests and commits once, in order (E114, E115)", () => {
  const pr = (n: number, op = "link"): Event => ({ op, pr: `https://github.com/o/r/pull/${n}` });
  const commit = (id: string): Event => ({ op: "link", commit: id, url: `https://github.com/o/r/commit/${id.split("@")[1]}` });
  expect(file(build({ "T-1": [pr(7)] }), "T-1/relations.md")).toMatch(/prs: \[https:\/\/github\.com\/o\/r\/pull\/7\]\n[\s\S]*## Pull requests\n- https:\/\/github\.com\/o\/r\/pull\/7\n/);
  const out = file(build({ "T-1": [pr(10), pr(9), pr(9), pr(10, "unlink"), commit("a@1234567"), commit("B@abcdef0")] }), "T-1/relations.md");
  expect(out).toContain("prs: [https://github.com/o/r/pull/9]\ncommits: [B@abcdef0, a@1234567]\n");
  expect(out).toContain("## Commits\n- [B@abcdef0](https://github.com/o/r/commit/abcdef0)\n- [a@1234567](https://github.com/o/r/commit/1234567)\n");
});

describe("untrusted URLs and paths", () => {
  const onEvent = (event: Event, extra?: Record<string, string>) => check(build({ "T-1": [event] }, undefined, extra));
  const located = (location: string) => check(tree({ tickets: { "T-1": { attachments: [["1", "a", location, "", "text/plain", "", "Jane Doe", "2026-11-06T10:00:00Z"]] } } }));
  const bad = ["javascript:alert(1)", "file:///etc/passwd", "data:text/html,x", "//evil.example/x", "ftp://x", "https:x", " https://x", "https://x\n", "https://", "https://x.example/a|b)c](javascript:1)", "https://x/<a>"];

  it.each([...bad, "http://x"])("rejects %j (X30, X31)", (url) => {
    expect(onEvent(link("blocks", "X-1", { url })).filter((d) => d.file.endsWith("jsonl"))).toMatchObject([{ rule: "url-invalid", line: 2 }]);
    expect(onEvent({ op: "link", pr: url }).filter((d) => d.file.endsWith("jsonl"))).toMatchObject([{ rule: "url-invalid", line: 2 }]);
    if (/^\S+$/.test(url) && !/[[\]<>|]/.test(url)) {
      const found = check(setKey(tree(), "tickets/T-1/ticket.md", "imported_from", url));
      expect(found).toMatchObject([{ severity: "error", file: "tickets/T-1/ticket.md" }]);
    }
  });
  it("takes the scheme in any case, and http for an attachment (X30, X31)", () => {
    expect(onEvent(link("blocks", "X-1", { url: "HTTPS://x" }))).toEqual([]);
    for (const location of ["http://x", "HTTP://x", "https://x/a"]) expect(located(location)).toEqual([]);
    for (const location of ["http:x", "javascript:alert(1)"]) expect(rules(located(location))).toContain("url-invalid");
  });

  const change = (path: string): Event => ({ op: "link", change: "x", path });
  it.each([
    "../other/openspec/changes/x", "/openspec/changes/x", "openspec\\changes\\x", "a/../openspec/changes/x", "openspec/changes/X", "openspec/changes/-x", "openspec/changes/x/",
    "openspec/changes/archive/2026-1-01-x", "openspec/changes/archive/2026-12-01-", "./openspec/changes/x", ".../openspec/changes/x", "openspec/changes/archive/2026-13-45-x",
  ])("rejects the change path %s (X32, X33)", (path) => {
    expect(onEvent(change(path)).filter((d) => d.file.endsWith("jsonl"))).toMatchObject([{ rule: "change-path-invalid", line: 2 }]);
  });
  it.each(["openspec/changes/a", "m.x/openspec/changes/a-1", "openspec/changes/archive/2026-12-01-a"])("accepts the change path %s (X32)", (path) => {
    expect(onEvent(change(path), { [`${path}/proposal.md`]: "x" })).toEqual([]);
  });
});
