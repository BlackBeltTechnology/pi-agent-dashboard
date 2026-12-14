/**
 * codegraph.json read / validate / merge-write (test-plan E1–E6).
 * See change: codegraph-project-config-wizard (tasks 1.1, 1.2, 1.6–1.11).
 */
import { chmodSync, existsSync, linkSync, lstatSync, mkdirSync, readdirSync, readFileSync, realpathSync, symlinkSync, writeFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { CODEGRAPH_CONFIG_FILENAME, readConfig, validateConfigEdit, writeConfig } from "../index.js";
import { tmp } from "./fake-codegraph.js";

const posix = process.platform !== "win32";

function project(initial?: unknown): { root: string; file: string } {
  const root = tmp("cg-config-");
  const file = path.join(root, CODEGRAPH_CONFIG_FILENAME);
  if (initial !== undefined) writeFileSync(file, typeof initial === "string" ? initial : JSON.stringify(initial, null, 2));
  return { root, file };
}
const readJson = (file: string) => JSON.parse(readFileSync(file, "utf8")) as Record<string, unknown>;

describe("validateConfigEdit", () => {
  it("E2: empty-string entry and non-array rejected naming `exclude`; a normal entry accepted", () => {
    const empty = validateConfigEdit({ exclude: [""] });
    expect(empty.ok).toBe(false);
    if (!empty.ok) expect(empty.issues[0].field).toBe("exclude");
    const ok = validateConfigEdit({ exclude: ["a"] });
    expect(ok).toEqual({ ok: true, value: { exclude: ["a"] } });
    const notArray = validateConfigEdit({ exclude: "a" });
    expect(notArray.ok).toBe(false);
    if (!notArray.ok) expect(notArray.issues[0].field).toBe("exclude");
  });

  it("rejects whitespace-only entries, non-string entries, NUL bytes, oversize entries/lists, unknown keys, non-objects", () => {
    for (const bad of [{ include: ["  "] }, { include: [1] }, { deprioritize: ["a\0b"] }, { exclude: ["x".repeat(501)] }, { exclude: Array.from({ length: 1001 }, (_, i) => `p${i}`) }, { webRoot: "x" }, null, [], "x"]) {
      expect(validateConfigEdit(bad).ok, JSON.stringify(bad)?.slice(0, 40)).toBe(false);
    }
  });

  it("an empty edit and empty lists are valid", () => {
    expect(validateConfigEdit({}).ok).toBe(true);
    expect(validateConfigEdit({ exclude: [], include: [], deprioritize: [] }).ok).toBe(true);
  });
});

describe("writeConfig — merge", () => {
  it("E1: preserves extensions and webRoot, sets exclude", async () => {
    const { root, file } = project({ extensions: { ".lua": "lua" }, webRoot: "web", exclude: [] });
    const r = await writeConfig(root, { exclude: ["spike/"] }, { overwrite: true });
    expect(r.ok).toBe(true);
    const written = readJson(file);
    expect(written.extensions).toEqual({ ".lua": "lua" });
    expect(written.webRoot).toBe("web");
    expect(written.exclude).toEqual(["spike/"]);
  });

  it("keeps key order of the existing file and appends new keys", async () => {
    const { root, file } = project({ webRoot: "web", exclude: ["a/"], includeIgnored: ["x/"] });
    await writeConfig(root, { exclude: ["b/"], deprioritize: ["scripts/"] }, { overwrite: true });
    expect(Object.keys(readJson(file))).toEqual(["webRoot", "exclude", "includeIgnored", "deprioritize"]);
  });

  it("E3: a tolerated-but-odd untouched key passes through unvalidated", async () => {
    const { root, file } = project({ webRoot: "/abs", include: [7, ""], exclude: [] });
    const r = await writeConfig(root, { exclude: ["a/"] }, { overwrite: true });
    expect(r.ok).toBe(true);
    const written = readJson(file);
    expect(written.webRoot).toBe("/abs");
    expect(written.include).toEqual([7, ""]);
    expect(written.exclude).toEqual(["a/"]);
  });

  it("a key re-sent unchanged is not re-validated; a changed invalid key is refused and nothing is written", async () => {
    const { root, file } = project({ include: ["ok/", ""], exclude: [] });
    const same = await writeConfig(root, { include: ["ok/", ""], exclude: ["z/"] }, { overwrite: true });
    expect(same.ok).toBe(true);
    const bad = await writeConfig(root, { include: ["ok/", "", "  "], exclude: ["q/"] }, { overwrite: true });
    expect(bad).toMatchObject({ ok: false, code: "invalid" });
    if (!bad.ok && bad.code === "invalid") expect(bad.issues.map((i) => i.field)).toEqual(["include"]);
    expect(readJson(file).exclude).toEqual(["z/"]);
  });

  it("an invalid edit on a fresh project writes nothing", async () => {
    const { root, file } = project();
    const r = await writeConfig(root, { exclude: [""] });
    expect(r).toMatchObject({ ok: false, code: "invalid" });
    expect(existsSync(file)).toBe(false);
  });

  it("creates the file when absent (trailing newline, only the sent keys)", async () => {
    const { root, file } = project();
    const r = await writeConfig(root, { exclude: ["a/"], deprioritize: ["scripts/"] });
    expect(r).toMatchObject({ ok: true, created: true, path: path.join(realpathSync(root), CODEGRAPH_CONFIG_FILENAME) });
    expect(readFileSync(file, "utf8")).toBe(`${JSON.stringify({ exclude: ["a/"], deprioritize: ["scripts/"] }, null, 2)}\n`);
  });

  it("refuses an unparseable or non-object existing file (never discards content), even with overwrite", async () => {
    for (const text of ["{not json", "[1,2]", "null"]) {
      const { root, file } = project(text);
      const r = await writeConfig(root, { exclude: ["a/"] }, { overwrite: true });
      expect(r).toMatchObject({ ok: false, code: "invalid-json" });
      expect(readFileSync(file, "utf8")).toBe(text);
    }
  });
});

describe("writeConfig — safety", () => {
  it.skipIf(!posix)("E4: a target root resolving outside the project directory is refused and nothing is written there", async () => {
    const proj = tmp("cg-proj-");
    const other = tmp("cg-other-");
    const viaDotDot = path.join(proj, "..", path.basename(other));
    expect(await writeConfig(viaDotDot, { exclude: ["a/"] }, { within: proj })).toMatchObject({ ok: false, code: "path-escape" });
    const link = path.join(proj, "evil");
    symlinkSync(other, link);
    expect(await writeConfig(link, { exclude: ["a/"] }, { within: proj })).toMatchObject({ ok: false, code: "path-escape" });
    expect(existsSync(path.join(other, CODEGRAPH_CONFIG_FILENAME))).toBe(false);
  });

  it("writes inside `within` (the root itself and a subdirectory)", async () => {
    const proj = tmp("cg-proj-");
    mkdirSync(path.join(proj, "sub"));
    expect((await writeConfig(proj, { exclude: ["a/"] }, { within: proj })).ok).toBe(true);
    expect((await writeConfig(path.join(proj, "sub"), { exclude: ["a/"] }, { within: proj })).ok).toBe(true);
  });

  it("a missing or non-directory root is refused", async () => {
    const proj = tmp("cg-proj-");
    expect(await writeConfig(path.join(proj, "nope"), { exclude: ["a/"] })).toMatchObject({ ok: false, code: "bad-root" });
    writeFileSync(path.join(proj, "f"), "x");
    expect(await writeConfig(path.join(proj, "f"), { exclude: ["a/"] })).toMatchObject({ ok: false, code: "bad-root" });
  });

  it("E5: existing file without overwrite → exists (409), file unchanged", async () => {
    const { root, file } = project({ exclude: ["old/"] });
    const before = readFileSync(file, "utf8");
    const r = await writeConfig(root, { exclude: ["new/"] });
    expect(r).toMatchObject({ ok: false, code: "exists", status: 409 });
    expect(readFileSync(file, "utf8")).toBe(before);
    expect((await writeConfig(root, { exclude: ["new/"] }, { overwrite: false })).ok).toBe(false);
  });

  it.skipIf(!posix)("E5: overwrite replaces atomically (rename: new inode, an old hard link keeps the old content, no temp left behind)", async () => {
    const { root, file } = project({ exclude: ["old/"] });
    const hard = path.join(root, "hard.json");
    linkSync(file, hard);
    chmodSync(file, 0o640);
    const inoBefore = lstatSync(file).ino;
    const r = await writeConfig(root, { exclude: ["new/"] }, { overwrite: true });
    expect(r.ok).toBe(true);
    expect(lstatSync(file).ino).not.toBe(inoBefore);
    expect(readJson(hard).exclude).toEqual(["old/"]);
    expect(readJson(file).exclude).toEqual(["new/"]);
    expect(lstatSync(file).mode & 0o777).toBe(0o640);
    expect(readdirSync(root).sort()).toEqual(["codegraph.json", "hard.json"]);
  });

  it.skipIf(!posix)("E6: a symlinked codegraph.json is refused for read and write; the target is untouched", async () => {
    const outside = tmp("cg-out-");
    const target = path.join(outside, "hosts");
    writeFileSync(target, "127.0.0.1 localhost\n");
    const { root, file } = project();
    symlinkSync(target, file);
    expect(await readConfig(root)).toMatchObject({ kind: "refused", reason: "symlink" });
    for (const overwrite of [false, true]) {
      expect(await writeConfig(root, { exclude: ["a/"] }, { overwrite })).toMatchObject({ ok: false, code: "symlink" });
    }
    expect(readFileSync(target, "utf8")).toBe("127.0.0.1 localhost\n");
    expect(lstatSync(file).isSymbolicLink()).toBe(true);
  });

  it("a directory named codegraph.json and an oversized file are refused for read", async () => {
    const d = project();
    mkdirSync(d.file);
    expect(await readConfig(d.root)).toMatchObject({ kind: "refused", reason: "not-file" });
    const big = project("x".repeat(1024 * 1024 + 1));
    expect(await readConfig(big.root)).toMatchObject({ kind: "refused", reason: "too-large" });
  });
});

describe("readConfig", () => {
  it("missing → { kind: missing }", async () => {
    expect(await readConfig(project().root)).toEqual({ kind: "missing" });
  });

  it("ok → raw object plus the three lists (non-string entries dropped from the view only)", async () => {
    const { root } = project({ exclude: ["a/", 3], webRoot: "w" });
    const r = await readConfig(root);
    expect(r).toMatchObject({ kind: "ok", raw: { exclude: ["a/", 3], webRoot: "w" }, lists: { exclude: ["a/"], include: [], deprioritize: [] } });
  });

  it("unparseable → invalid-json", async () => {
    expect(await readConfig(project("{nope").root)).toMatchObject({ kind: "invalid-json" });
  });
});
