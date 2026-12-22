import * as childProcess from "node:child_process";
import { createHash } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import { checkTree, type ReadAdapter } from "../index.js";
import { adapter, brief, check, edit, type Files, pointer, rules, text, tree } from "./helpers/fixture.js";

vi.mock("node:child_process", { spy: true });

const [A, B] = ["a".repeat(64), "b".repeat(64)];
const DATE = "2026-11-06T10:00:00Z";
const FOLDER = "tickets/JNG-6440/";
const TABLE = `${FOLDER}attachments.md`;
const stored = (oid = A, size = "1024", id = "58123", file = "screenshot.png") => [id, file, `attachments/${id}-${file}`, size, "image/png", oid, "Jane Doe", DATE];
const remote = (location: string) => ["58123", "screenshot.png", location, "", "image/png", "", "Jane Doe", DATE];
const build = (rows: (string | string[])[], files: Record<string, string | Uint8Array> = {}): Files => tree({ tickets: { "JNG-6440": { attachments: rows, files } } });
const FILE = "58123-screenshot.png";
const valid = () => build([stored()], { [FILE]: pointer(A, 1024) });
/** Replace a cell of a valid table; derived frontmatter stays as it was. */
const withCell = (from: string, to: string) => edit(valid(), TABLE, `| ${from} |`, `| ${to} |`);
const sha = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");

describe("rows", () => {
  it("accepts stored, repo and URL rows and reads only the pointer (E247, E248)", () => {
    expect(check(valid())).toEqual([]);
    const rows = [stored(), ["58124", ...remote(`repo:docs/spec.pdf@${"0123456789".repeat(4)}`).slice(1)], ["58125", ...remote("https://example.com/a.pdf").slice(1)]];
    const files = build(rows, { [FILE]: pointer(A, 1024) });
    const a = adapter(files);
    expect(checkTree(a, [...files.keys(), "docs/spec.pdf"])).toEqual([]);
    expect(a.log.reads.filter((p) => !p.startsWith("tickets/"))).toEqual([]);
  });
  it.each(["a-7K2M9P", "58123", "123456789012345"])("accepts the id %s (E31)", (id) => {
    expect(check(build([stored(A, "1024", id)], { [`${id}-screenshot.png`]: pointer(A, 1024) }))).toEqual([]);
  });
  it.each(["058123", "1234567890123456", "a-58123", "0", "a-7k2m9p"])("rejects the id %s (E31)", (id) => {
    expect(rules(check(withCell("58123", id)))).toEqual(["id-invalid"]);
  });
  it.each(["2026-11-16 10:00", "2026-11-16T10:00Z", "2026-11-16T10:00:00+01:00", "2026-11-16T10:00:00.000Z", "2026-11-16t10:00:00z", "2026-02-30T10:00:00Z"])("rejects created %s (E252)", (created) => {
    const line = text(valid(), TABLE).split("\n").findIndex((l) => l.startsWith("| 58123")) + 1;
    expect(check(withCell(DATE, created))).toMatchObject([{ rule: "attachment-row", file: TABLE, line }]);
  });
  it("escapes a pipe in a cell (E253)", () => {
    const row = ["1", "a\\|b.png", "attachments/1-a_b.png", "1024", "image/png", A, "Jane Doe", DATE];
    expect(check(build([row], { "1-a_b.png": pointer(A, 1024) }))).toEqual([]);
    expect(rules(check(withCell("screenshot.png", "a|b.png")))).toEqual(["attachment-row"]);
  });
  it("wants the table, filled cells and canonical order", () => {
    expect(rules(check(edit(valid(), TABLE, "| id | file |", "| id | name |")))).toContain("attachment-row");
    for (const [from, to] of [["image/png", " "], ["1024", ""], [A, ""], ["1024", "01"], [A, "ABC"]]) expect(rules(check(withCell(from, to))), `${from} → ${to}`).toEqual(["attachment-row"]);
    const files = build([remote("https://x.example/1"), ["9", ...remote("https://x.example/2").slice(1)]]);
    const [first, second] = text(files, TABLE).trimEnd().split("\n").slice(-2);
    expect(first).toMatch(/^\| 9 /);
    expect(rules(check(edit(files, TABLE, `${first}\n${second}`, `${second}\n${first}`)))).toEqual(["attachment-row"]);
  });
});

describe("files", () => {
  it("reports a file no row names (E250)", () => {
    const files = tree({ tickets: { "T-1": { files: { "a-7K2M9P-log.txt": "x" } } } });
    expect(brief(check(files))).toEqual(["attachment-orphan T-1/attachments/a-7K2M9P-log.txt"]);
  });
  it("compares names exactly and ignores untracked ones (E251)", () => {
    for (const name of [".gitkeep", "sub/x.png"]) expect(brief(check(valid().set(`${FOLDER}attachments/${name}`, "x")))).toEqual([`attachment-orphan JNG-6440/attachments/${name}`]);
    const files = valid().set(`${FOLDER}attachments/tmp.png`, "x");
    expect(checkTree(adapter(files), [...files.keys()].filter((p) => !p.endsWith("tmp.png")))).toEqual([]);
    const upper = valid();
    upper.set(`${FOLDER}attachments/58123-Screenshot.png`, pointer(A, 1024));
    upper.delete(`${FOLDER}attachments/${FILE}`);
    expect(brief(check(upper)).sort()).toEqual(["attachment-file-missing JNG-6440/attachments.md", "attachment-orphan JNG-6440/attachments/58123-Screenshot.png"]);
  });
  it("names the row of a missing file (E265)", () => {
    const files = valid();
    files.delete(`${FOLDER}attachments/${FILE}`);
    const [found, ...rest] = check(files);
    expect(rest).toEqual([]);
    expect(found).toMatchObject({ rule: "attachment-file-missing", file: TABLE });
    expect(found.message).toContain("58123");
    expect(text(files, TABLE).split("\n")[(found.line ?? 0) - 1]).toContain("| 58123 |");
  });
});

describe("locations", () => {
  it.each([
    ["attachments/../../JNG-11/ticket.md", "attachment-location"], ["attachments\\\\58123-screenshot.png", "attachment-location"], ["/attachments/58123-screenshot.png", "attachment-location"],
    ["attachments/58124-screenshot.png", "attachment-location"], ["attachments/58123-screenshot.PNG", "attachment-location"], ["attachments/%2e%2e/x", "attachment-location"], ["../x", "attachment-location"],
    ["repo:../x@3f2a9c1", "attachment-location"], ["file:///etc/passwd", "url-invalid"], ["javascript:alert(1)", "url-invalid"],
  ])("rejects %s and does not read it (E254–E256)", (location, rule) => {
    const files = withCell(`attachments/${FILE}`, location).set("tickets/JNG-11/ticket.md", "x");
    const a = adapter(files);
    const tracked = [...files.keys()].filter((p) => !p.startsWith("tickets/JNG-11"));
    expect(checkTree(a, tracked)).toMatchObject([{ rule, file: TABLE }]);
    const outside = [...a.log.reads, ...a.log.types].filter((p) => p.includes("JNG-11") || p.includes("passwd") || p.includes(".."));
    expect(outside).toEqual([]);
  });
  it("wants the file tracked (E255)", () => {
    const files = valid();
    expect(brief(checkTree(adapter(files), [...files.keys()].filter((p) => !p.endsWith(FILE))))).toEqual(["attachment-location JNG-6440/attachments.md"]);
  });
});

describe("agreement with the file", () => {
  it("compares the pointer without git-lfs (E260)", () => {
    vi.clearAllMocks();
    const files = build([stored(B)], { [FILE]: pointer(A, 1024) });
    const a = adapter(files);
    expect(checkTree(a, [...files.keys()])).toMatchObject([{ rule: "attachment-pointer-mismatch", file: TABLE }]);
    expect(a.log.reads.filter((p) => p.includes("attachments/"))).toEqual([`${FOLDER}attachments/${FILE}`]);
    expect(childProcess.spawn).not.toHaveBeenCalled();
    expect(childProcess.spawnSync).not.toHaveBeenCalled();
  });
  it("reads the pointer format (E261)", () => {
    const run = (content: string) => rules(check(build([stored()], { [FILE]: content })));
    expect(run(pointer(A, 1025))).toEqual(["attachment-pointer-mismatch"]);
    expect(run(pointer(A, 1024).replace("oid", `ext-0-foo sha256:${B}\noid`))).toEqual([]);
    expect(run(pointer(A, 1024).split("\n").slice(1).join("\n"))).toEqual(["attachment-pointer-mismatch"]);
    expect(run(pointer(A, 1024).replaceAll("\n", "\r\n"))).toEqual([]);
  });
  it("hashes downloaded content (E262)", () => {
    const bytes = new Uint8Array(2048).fill(7);
    const run = (oid: string, size: string) => rules(check(build([stored(oid, size)], { [FILE]: bytes })));
    expect(run(sha(bytes), "2048")).toEqual([]);
    expect(run(A, "2048")).toEqual(["attachment-pointer-mismatch"]);
    expect(run(sha(bytes), "2047")).toEqual(["attachment-pointer-mismatch"]);
  });

  /** A virtual file of a given size, so no test allocates it. */
  const huge = (size: number, sized = true) => {
    const files = valid();
    const path = `${FOLDER}attachments/${FILE}`;
    const plain = adapter(files);
    let bytes = 0;
    const chunk = new Uint8Array(1024 * 1024);
    const a: ReadAdapter = {
      ...plain,
      size: sized ? (p) => (p === path ? size : (plain.size?.(p) as number)) : undefined,
      *chunks(p) {
        if (p !== path) return yield* plain.chunks?.(p) ?? [];
        for (let left = size; left > 0; left -= chunk.length) {
          bytes += Math.min(left, chunk.length);
          yield chunk.subarray(0, Math.min(left, chunk.length));
        }
      },
    };
    return { found: checkTree(a, [...files.keys()]), bytes };
  };
  it("hashes up to 64 MiB and warns above (E263, P13)", () => {
    expect(rules(huge(67_108_864).found)).toEqual(["attachment-pointer-mismatch"]);
    for (const size of [67_108_865, 200 * 1024 * 1024]) {
      const { found, bytes } = huge(size);
      expect(found).toMatchObject([{ rule: "attachment-not-verified", severity: "warning", message: expect.stringContaining("not verified") }]);
      expect(bytes).toBe(0);
    }
    const streamed = huge(200 * 1024 * 1024, false);
    expect(rules(streamed.found)).toEqual(["attachment-not-verified"]);
    expect(streamed.bytes).toBeLessThanOrEqual(67_108_864 + 1024 * 1024);
  });
  it("takes the budget from the options (E264)", () => {
    const run = (size: number, hashBudgetBytes: number) => rules(check(build([stored()], { [FILE]: new Uint8Array(size) }), { hashBudgetBytes }));
    expect(run(1024, 1024)).toEqual(["attachment-pointer-mismatch"]);
    expect(run(1025, 1024)).toEqual(["attachment-not-verified"]);
    expect(run(2, 0)).toEqual(["attachment-not-verified"]);
    expect(check(valid(), { hashBudgetBytes: 0 })).toEqual([]);
  });
  it("never passes a file it could not read to the end (X48)", () => {
    const bytes = new Uint8Array(2048);
    const files = build([stored(sha(bytes), "2048")], { [FILE]: bytes });
    const broken: ReadAdapter = {
      ...adapter(files),
      *chunks() {
        yield bytes.subarray(0, 1024);
        throw new Error("EIO");
      },
    };
    expect(brief(checkTree(broken, [...files.keys()]))).toEqual([`read-failed JNG-6440/attachments/${FILE}`]);
  });
});
