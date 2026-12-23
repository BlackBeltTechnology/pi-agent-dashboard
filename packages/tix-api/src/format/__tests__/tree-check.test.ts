import * as childProcess from "node:child_process";
import * as fs from "node:fs";
import { existsSync, readFileSync } from "node:fs";
import * as http from "node:http";
import * as net from "node:net";
import { describe, expect, it, vi } from "vitest";
import { parse } from "yaml";
import { checkTree, derive, getSchema, parseFrontmatter, RULES, regenerate } from "../index.js";
import {
  adapter,
  brief,
  check,
  config,
  create,
  edit,
  errors,
  eventId,
  events,
  type Files,
  folderSources,
  link,
  move,
  pointer,
  random,
  rules,
  setKey,
  shuffle,
  text,
  tree,
  unlink,
} from "./helpers/fixture.js";

vi.mock("node:fs", { spy: true });
vi.mock("node:child_process", { spy: true });
vi.mock("node:net", { spy: true });
vi.mock("node:http", { spy: true });

const OID = "a".repeat(64);
const COMMENT = "### 2026-11-05 10:00 · Jane Doe · c-1\nthemes: decision\n\nHello\n";
const ROW = ["58123", "s.png", "attachments/58123-s.png", "10", "image/png", OID, "Jane Doe", "2026-11-06T10:00:00Z"];

/** `JNG-10` with every file kind, linked to a minimal `T-1`. */
const full = (): Files =>
  tree({
    tickets: {
      "JNG-10": {
        events: [create(), link("blocks", "T-1"), move("todo", "in-progress")],
        comments: COMMENT,
        attachments: [ROW],
        files: { "58123-s.png": pointer(OID, 10) },
      },
      "T-1": { events: [create(), link("is_blocked_by", "JNG-10")] },
    },
  });

describe("tree check API", () => {
  it("returns nothing for a valid tree, whatever the order of the tracked list (E16)", () => {
    const files = full();
    expect(check(files)).toEqual([]);
    expect(check(files)).toEqual([]);
    const tracked = [...files.keys()];
    for (let seed = 0; seed < 5; seed++) expect(checkTree(adapter(files), shuffle(tracked, random(seed)), {})).toEqual([]);
  });

  it("touches neither the file system, a process nor the network (E5, E293)", () => {
    const files = full();
    const cfg = parse(text(files, "tickets/config.yaml"));
    const sources = folderSources("T-1", {});
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    vi.clearAllMocks();
    expect(check(files)).toEqual([]);
    regenerate(sources, cfg);
    derive(sources, cfg);
    parseFrontmatter(sources["ticket.md"] as string);
    getSchema("ticket");
    for (const module of [fs, childProcess, net, http]) {
      for (const [name, fn] of Object.entries(module)) if (vi.isMockFunction(fn)) expect(fn, name).not.toHaveBeenCalled();
    }
    expect(vi.isMockFunction(fs.readFileSync)).toBe(true);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("ignores everything outside the root tickets/ (E17)", () => {
    const files = full();
    for (const path of ["README.md", "docs/tickets/JNG-1/ticket.md", "packages/x/tickets/notes.txt"]) files.set(path, "x");
    const a = adapter(files);
    expect(checkTree(a, [...files.keys()])).toEqual([]);
    expect([...a.log.reads, ...a.log.types].filter((p) => p !== "tickets" && !p.startsWith("tickets/"))).toEqual([]);
  });

  it("compares names case-sensitively and reads a backslash as a slash (E18)", () => {
    const files = full();
    const tracked = [...files.keys()].map((p) => p.replaceAll("/", "\\"));
    expect(checkTree(adapter(files), tracked)).toEqual([]);
    files.set("tickets/JNG-10/Ticket.md", text(files, "tickets/JNG-10/ticket.md"));
    files.set("tickets/jng-10/ticket.md", "x");
    expect(brief(check(files))).toEqual(["layout-unexpected-file JNG-10/Ticket.md", "key-invalid jng-10"]);
  });
});

describe("layout", () => {
  it("reports each tracked stray entry and no untracked one (E25)", () => {
    const files = tree();
    const tracked = [...files.keys(), "tickets/notes.txt", "tickets/.gitattributes", "tickets/drafts/x.md", "tickets/index.MD"];
    for (const path of tracked) if (!files.has(path)) files.set(path, "x");
    const noise = ["tickets/.DS_Store", "tickets/.lock", "tickets/T-1/ticket.md.orig"];
    for (const path of noise) files.set(path, "x");
    const a = adapter(files);
    expect(brief(checkTree(a, tracked)).sort()).toEqual([
      "key-invalid drafts",
      "layout-unexpected-file .gitattributes",
      "layout-unexpected-file index.MD",
      "layout-unexpected-file notes.txt",
    ]);
    expect(a.log.reads.filter((p) => noise.includes(p))).toEqual([]);
  });

  it.each(["AGENTS.md", "config.yaml", ".frontmatter.yaml"])("requires %s (E26)", (name) => {
    const files = tree();
    files.delete(`tickets/${name}`);
    expect(brief(check(files))).toEqual([`layout-missing-entry ${name}`]);
  });
  it("has nothing to say without a tickets/ folder (E26)", () => {
    expect(checkTree(adapter(new Map([["README.md", "x"]])), ["README.md"])).toEqual([]);
  });

  it("ties each optional file to its content (E27)", () => {
    const files = tree({
      tickets: {
        "JNG-10": {},
        "JNG-11": { comments: COMMENT },
        "JNG-13": { events: [create(), link("relates_to", "JNG-14"), unlink("relates_to", "JNG-14")] },
        "JNG-14": {},
        "JNG-15": { events: [create(), link("parent", "JNG-14")] },
        "JNG-16": { attachments: [ROW], files: { "58123-s.png": pointer(OID, 10) } },
      },
    });
    files.delete("tickets/JNG-10/events.jsonl");
    edit(files, "tickets/JNG-11/comments.md", COMMENT, "");
    files.set("tickets/JNG-13/relations.md", "---\nschema: relations\nkey: JNG-13\nparent:\nchildren: []\nchanges: []\nprs: []\ncommits: []\n---\n# Relations of JNG-13\n");
    files.delete("tickets/JNG-15/relations.md");
    edit(files, "tickets/JNG-16/attachments.md", `| ${ROW.join(" | ")} |\n`, "");
    const found = brief(check(files));
    for (const expected of [
      "layout-missing-entry JNG-10/events.jsonl",
      "derived-mismatch JNG-11/comments.md",
      "derived-mismatch JNG-13/relations.md",
      "derived-mismatch JNG-15/relations.md",
      "derived-mismatch JNG-16/attachments.md",
    ]) {
      expect(found).toContain(expected);
    }
  });

  it("allows only the five files and attachments/ in a folder (E28)", () => {
    const files = full();
    files.set("tickets/JNG-10/screenshot.png", "x").set("tickets/JNG-10/notes.md", "x");
    files.set("tickets/JNG-20/events.jsonl", events(create()));
    expect(brief(check(files))).toEqual([
      "layout-unexpected-file JNG-10/notes.md",
      "layout-unexpected-file JNG-10/screenshot.png",
      "layout-missing-entry JNG-20/ticket.md",
    ]);
    expect(brief(check(tree().set("tickets/T-2/foo.txt", "x")))).toEqual(["layout-missing-entry T-2/events.jsonl", "layout-unexpected-file T-2/foo.txt", "layout-missing-entry T-2/ticket.md"]);
  });
});

describe("keys", () => {
  const oneLetter = () => config((c) => Object.assign(c, { prefix: "T", local_prefixes: [] }));
  it.each(["T-1", "T-12", "T-999999999999999"])("accepts %s (E29)", (key) => {
    expect(check(tree({ config: oneLetter(), tickets: { [key]: {} } }))).toEqual([]);
  });
  it.each(["T-1000000000000000", "T-0", "T-01", "t-1", "1T-1", "T_X-1", "T--1", "T-1 ", "Ｔ-1", "T-"])("rejects %j (E29)", (key) => {
    const files = tree({ config: oneLetter(), tickets: {} });
    files.set(`tickets/${key}/ticket.md`, "x");
    expect(brief(check(files))).toEqual([`key-invalid ${key}`]);
  });
  it("compares the key of every file with its folder (E29)", () => {
    for (const name of ["ticket.md", "relations.md", "comments.md", "attachments.md"]) {
      const found = check(setKey(full(), `tickets/JNG-10/${name}`, "key", "JNG-11"));
      expect(brief(found)).toEqual([`key-mismatch JNG-10/${name}`]);
    }
  });
  it("tells local keys from external ones by the whole prefix (E30)", () => {
    const cfg = config((c) => Object.assign(c, { local_prefixes: ["OLD"] }));
    const targets = ["JNG-2", "OLD-5", "JN-1", "JNGX-1", "ABC_D-3"];
    const files = tree({ config: cfg, tickets: { "JNG-1": { events: [create(), ...targets.map((t) => link("blocks", t))] } } });
    const found = check(files);
    expect(rules(found)).toEqual(Array(5).fill("relation-target-missing"));
    const external = found.filter((d) => d.message.includes("external")).map((d) => /target (\S+)/.exec(d.message)?.[1]);
    expect(external.sort()).toEqual(["ABC_D-3", "JN-1", "JNGX-1"]);
    const bad = tree({ config: cfg, tickets: { "JNG-1": { events: [create(), link("blocks", "ABC_D-0", { url: "https://x.example" })] } } });
    expect(rules(check(bad))).toContain("event-schema");
    expect(brief(check(tree({ config: cfg, tickets: { "ABC-1": {} } })))).toEqual(["key-invalid ABC-1"]);
  });
  it.each(["10", "[JNG-10]", "", "JNG-10 # c"])("rejects key: %s (X10)", (value) => {
    const found = check(setKey(full(), "tickets/JNG-10/ticket.md", "key", value));
    expect(found.map((d) => d.file)).toEqual(["tickets/JNG-10/ticket.md"]);
    expect(errors(found)).toHaveLength(1);
  });
});

it("checks rank as a canonical non-negative integer (E220)", () => {
  const withRank = (v: string) => check(setKey(tree(), "tickets/T-1/ticket.md", "rank", v));
  for (const v of ["", "0", "1"]) expect(withRank(v)).toEqual([]);
  for (const v of ["-1", "-5", "1.5", '"3"', "9007199254740993", "1e3", "0x10"]) {
    const found = withRank(v);
    expect(brief(found), v).toEqual(["schema-value T-1/ticket.md"]);
    expect(found[0].message).toContain("rank");
  }
});

describe("conflict markers", () => {
  const ticket = "tickets/T-1/ticket.md";
  const FULL = "<<<<<<< HEAD\na\n=======\nb\n>>>>>>> develop\n";
  const described = (description: string) => tree({ tickets: { "T-1": { description } } });

  it("reports the sequence in events.jsonl at its first line (E283)", () => {
    const files = tree();
    const line = text(files, "tickets/T-1/events.jsonl");
    files.set("tickets/T-1/events.jsonl", `${line}<<<<<<< HEAD\n${events({ op: "assign", assignee: "Jane Doe", id: "AAAAAA" })}=======\n${events({ op: "assign", assignee: "", id: "BBBBBB" })}>>>>>>> develop\n`);
    expect(check(files)).toMatchObject([{ severity: "error", rule: "conflict-marker", file: "tickets/T-1/events.jsonl", line: 2 }]);
  });
  it("reports it in frontmatter, in a body, as diff3 and with CRLF (E284)", () => {
    const inFrontmatter = edit(tree(), ticket, "title: A ticket\n", FULL.replace("a", "title: a").replace("b", "title: b"));
    const inBody = full();
    inBody.set("tickets/JNG-10/comments.md", `${text(inBody, "tickets/JNG-10/comments.md")}${FULL}`);
    const diff3 = described(FULL.replace("=======", "||||||| base\nx\n======="));
    const crlf = full();
    crlf.set("tickets/JNG-10/comments.md", `${text(crlf, "tickets/JNG-10/comments.md")}${FULL}`.replaceAll("\n", "\r\n"));
    for (const files of [inFrontmatter, inBody, diff3, crlf]) expect(rules(check(files))).toEqual(["conflict-marker"]);
  });
  it.each([
    ["a setext heading", "Title\n=======\n"],
    ["a quoted mail", ">>>>>>> quoted\n"],
    ["no closing marker", "<<<<<<< x\n=======\n"],
    ["the reverse order", ">>>>>>> x\n=======\n<<<<<<< y\n"],
    ["no space after the marker", "<<<<<<<x\n=======\n>>>>>>> y\n"],
    ["a trailing space", "<<<<<<< x\n======= \n>>>>>>> y\n"],
    ["a fenced quote", `\`\`\`\n${FULL}\`\`\`\n`],
  ])("ignores %s (E285, E286)", (_name, body) => {
    expect(check(described(body))).toEqual([]);
    const files = full();
    files.set("tickets/JNG-10/comments.md", `${text(files, "tickets/JNG-10/comments.md")}\n${body}`);
    expect(check(files)).toEqual([]);
  });
});

describe("bounded untrusted input", () => {
  it("returns well-formed diagnostics for random bytes in any file (E287)", () => {
    const next = random(7);
    const base = full();
    const paths = [...base.keys()].filter((p) => !p.startsWith("tickets/.schema/")).slice(0, 7).concat("tickets/.schema/ticket.json");
    const spice = [0, 0xef, 0xbb, 0xbf, 0xed, 0xa0, 0x80, 0xc3, 0x28, 10, 13, 45, 58, 34, 91, 123];
    for (let run = 0; run < 2000; run++) {
      const path = paths[run % paths.length];
      const original = new TextEncoder().encode(text(base, path));
      const junk = Uint8Array.from({ length: Math.floor(next() * 40) }, () => (next() < 0.5 ? spice[Math.floor(next() * spice.length)] : Math.floor(next() * 256)));
      const cut = Math.floor(next() * original.length);
      const bytes = next() < 0.3 ? junk : new Uint8Array([...original.subarray(0, cut), ...junk, ...original.subarray(cut + Math.floor(next() * 20))]);
      for (const d of check(new Map(base).set(path, bytes))) {
        expect(["error", "warning"]).toContain(d.severity);
        expect(d.file).toMatch(/^tickets(\/[^\\]+)?$/);
        expect(RULES).toContain(d.rule);
        expect(d.message).not.toBe("");
        if (d.line !== undefined) expect(d.line).toBeGreaterThanOrEqual(1);
      }
    }
  }, 60_000);

  it("refuses a file over 8 MiB without parsing it, attachments excepted (E290)", () => {
    const at = (size: number) => {
      const files = full();
      const own = text(files, "tickets/JNG-10/comments.md");
      return files.set("tickets/JNG-10/comments.md", own + "x".repeat(size - Buffer.byteLength(own)));
    };
    expect(check(at(8_388_608)).filter((d) => d.rule === "size-limit")).toEqual([]);
    for (const size of [8_388_609, 9 * 1024 * 1024]) {
      const files = at(size);
      const a = adapter(files);
      expect(brief(checkTree(a, [...files.keys()]))).toEqual(["size-limit JNG-10/comments.md"]);
      expect(a.log.reads).not.toContain("tickets/JNG-10/comments.md");
    }
    const big = full().set("tickets/JNG-10/attachments/58123-s.png", new Uint8Array(9 * 1024 * 1024));
    expect(rules(check(big))).toEqual(["attachment-pointer-mismatch"]);
  });

  it("counts frontmatter and event-line bytes at the boundary (E291)", () => {
    const frontmatter = (bytes: number) => {
      const files = tree();
      const own = text(files, "tickets/T-1/ticket.md").split("---\n")[1];
      const alias = "aliases: []\n".length - 2 + 2;
      const fill = bytes - Buffer.byteLength(own) - alias;
      return setKey(files, "tickets/T-1/ticket.md", "aliases", `[${"é".repeat(Math.floor(fill / 2))}${fill % 2 ? "x" : ""}]`);
    };
    expect(Buffer.byteLength(text(frontmatter(65_536), "tickets/T-1/ticket.md").split("---\n")[1])).toBe(65_536);
    expect(check(frontmatter(65_536))).toEqual([]);
    expect(rules(check(frontmatter(65_537)))).toEqual(["size-limit"]);
    const line = (bytes: number) => {
      const event = { op: "assign", assignee: "" };
      const length = Buffer.byteLength(events(event)) - 1;
      return tree({ tickets: { "T-1": { events: [create(), { ...event, assignee: "x".repeat(bytes - length) }] } } });
    };
    expect(errors(check(line(16_384)))).toEqual([]);
    const long = line(16_384);
    expect(errors(check(edit(long, "tickets/T-1/events.jsonl", "xxx", "xxxx")))).toMatchObject([{ rule: "size-limit", line: 2 }]);
  });

  it("reports a symlink and never reads through it (E292)", () => {
    const files = full();
    for (const path of ["tickets/JNG-10/comments.md", "tickets/JNG-10", "tickets/JNG-10/attachments/58123-s.png"]) {
      const a = adapter(files, { types: { [path]: "symlink" } });
      const found = checkTree(a, [...files.keys()]);
      expect(found.filter((d) => d.rule === "symlink").map((d) => d.file)).toEqual([path]);
      expect(a.log.reads.filter((p) => p === path || p.startsWith(`${path}/`) || p === "/etc/passwd")).toEqual([]);
    }
  });

  it("does not follow a symlink checked out as a text file (E295)", () => {
    const files = full().set("tickets/JNG-10/comments.md", "../JNG-11/comments.md");
    const a = adapter(files);
    expect(brief(checkTree(a, [...files.keys()]))).toContain("frontmatter-missing JNG-10/comments.md");
    expect(a.log.reads.filter((p) => p.includes("JNG-11"))).toEqual([]);
  });

  it.each([
    ["an alias bomb", Array.from({ length: 9 }, (_, i) => `a${i}: &a${i} [${Array(9).fill(i ? `*a${i - 1}` : "x").join(", ")}]`).join("\n")],
    ["a function tag", "x: !!js/function 'function () { globalThis.evil = 1 }'"],
    ["a binary tag", "x: !!binary aGk="],
    ["a merge key", "<<: *x"],
    ["a repeated key", "status: done\nstatus: todo"],
    ["a prototype key", "__proto__: {polluted: 1}"],
    ["deep nesting", `x: ${"[".repeat(10_000)}`],
  ])("survives %s in frontmatter (E294)", (_name, lines) => {
    const files = tree();
    edit(files, "tickets/T-1/ticket.md", "\n---\n#", `\n${lines}\n---\n#`);
    expect(errors(check(files)).length).toBeGreaterThan(0);
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
    expect((globalThis as Record<string, unknown>).evil).toBeUndefined();
  });
});

describe("a read adapter that fails", () => {
  const path = "tickets/JNG-10/ticket.md";
  const run = (faults: Parameters<typeof adapter>[1]) => {
    const files = setKey(full(), "tickets/T-1/ticket.md", "rank", "-5");
    return brief(checkTree(adapter(files, faults), [...files.keys()]));
  };
  const other = "schema-value T-1/ticket.md";

  it("reports a throwing read and checks the other files (X1)", () => {
    const onRead = (p: string) => {
      if (p === path) throw new Error("EIO");
    };
    expect(run({ onRead })).toEqual(["read-failed JNG-10/ticket.md", other]);
  });
  it("reports a rejecting read (X47)", () => {
    const comments = "tickets/JNG-10/comments.md";
    expect(run({ onRead: (p) => (p === comments ? Promise.reject(new Error("EIO")) : undefined) })).toEqual(["read-failed JNG-10/comments.md", other]);
  });
  it("reports a tracked path that is missing or a directory, without reading it (X1, X2, X49)", () => {
    expect(run({ types: { [path]: undefined } })).toEqual(["read-failed JNG-10/ticket.md", other]);
    for (const name of ["events.jsonl", "comments.md"]) {
      expect(run({ types: { [`tickets/JNG-10/${name}`]: "directory" } })).toEqual([`read-failed JNG-10/${name}`, other]);
    }
    const found = run({ types: { "tickets/JNG-10": "file" } });
    expect(found).toContain("layout-unexpected-file JNG-10");
    expect(found).toContain(other);
  });
});

it("publishes exactly the rules of the spec table (E289)", () => {
  const root = new URL("../../../../../openspec/", import.meta.url);
  const spec = ["specs/ticket-common-format/spec.md", "changes/add-ticket-common-format/specs/ticket-common-format/spec.md"].map((p) => new URL(p, root)).find((p) => existsSync(p));
  const source = readFileSync(spec as URL, "utf8").split("| rule | severity | when |")[1].split("\n\n")[0];
  const table = [...source.matchAll(/^\| `([a-z-]+)` \| (.+?) \|/gm)].map((m) => ({ id: m[1], severity: m[2].split(" / ") }));
  expect(new Set(RULES)).toEqual(new Set(table.map((r) => r.id)));
  expect(RULES).toHaveLength(table.length);
  const shipped = JSON.parse(readFileSync(new URL("../../../schemas/rules.json", import.meta.url), "utf8")).rules;
  expect(shipped.map((r: { id: string; severity: string[] }) => ({ id: r.id, severity: r.severity }))).toEqual(table);
  // Every rule has a place that emits it.
  const code = ["attachments", "base", "binding", "comments", "config-check", "derive", "events", "frontmatter", "schemas", "source", "tree", "validate", "yaml-file"]
    .map((f) => readFileSync(new URL(`../${f}.ts`, import.meta.url), "utf8"))
    .join("");
  expect(RULES.filter((rule) => !code.includes(`"${rule}"`))).toEqual([]);
  expect(eventId(1)).toBe("000001");
});
