/**
 * Golden immutability gate (`scripts/check-golden-immutability.mjs`), test-plan
 * #B36 (task 1.14). Every scenario builds a tmp git repo holding the guarded
 * helper, the parity corpus, an empty divergence list and one golden file,
 * plants ONE commit on top, and drives the real CLI with `--root` + `--base HEAD~1`:
 *   (a) golden value change, case id not listed      → exit≠0 naming the case id
 *   (b) same change + id listed with reason 1-4        → exit 0
 *   (c) edit to the `assertGolden` helper              → exit≠0
 *   (d) edit to the `alias-parity.json` corpus         → exit≠0
 *   (e) divergence entry with reason 5                 → exit≠0
 * Plus: a NEW case id is allowed; a removed case id fails; first creation of the
 * guarded files passes. Exemplar: check-plugin-boundary.test.mjs.
 * See change: extract-roles-from-core.
 */
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";

const REPO_ROOT = path.resolve(import.meta.dirname, "..", "..");
const SCRIPT = path.join(REPO_ROOT, "scripts", "check-golden-immutability.mjs");
const HELPER = "packages/dashboard-plugin-runtime/src/test-support/assert-golden.ts";
const CORPUS = "packages/roles-plugin/src/__tests__/fixtures/alias-parity.json";
const DIVERGENCES = "packages/roles-plugin/src/__tests__/fixtures/alias-parity.divergences.json";
const GOLDEN = "packages/dashboard-plugin-runtime/src/test-support/goldens/resolver.json";

const tmpDirs = [];
afterEach(() => {
  for (const d of tmpDirs.splice(0)) fs.rmSync(d, { recursive: true, force: true });
});

function write(root, rel, content) {
  const abs = path.join(root, rel);
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, typeof content === "string" ? content : `${JSON.stringify(content, null, 2)}\n`);
}

function git(root, ...args) {
  const r = spawnSync("git", ["-C", root, "-c", "user.email=t@t", "-c", "user.name=t", "-c", "commit.gpgsign=false", ...args], { encoding: "utf8" });
  if (r.status !== 0) throw new Error(`git ${args.join(" ")}: ${r.stderr}`);
  return r.stdout;
}

function commitAll(root, msg) {
  git(root, "add", "-A");
  git(root, "commit", "-q", "--allow-empty", "-m", msg);
}

/** Tmp repo whose base commit carries the guarded files + one golden. */
function repo() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "golden-gate-"));
  tmpDirs.push(root);
  git(root, "init", "-q");
  write(root, HELPER, "export function assertGolden() {}\n");
  write(root, CORPUS, { refs: ["@fast"] });
  write(root, DIVERGENCES, {});
  write(root, GOLDEN, { "resolver/standard|@fast": { model: "anthropic/claude-haiku-4-5", level: "low" } });
  commitAll(root, "base");
  return root;
}

function run(root) {
  return spawnSync(process.execPath, [SCRIPT, "--root", root, "--base", "HEAD~1"], { encoding: "utf8" });
}

describe("golden immutability CI check (B36)", () => {
  it("(a) a golden value change whose case id is not listed fails, naming the case id", () => {
    const root = repo();
    write(root, GOLDEN, { "resolver/standard|@fast": { model: "anthropic/claude-haiku-4-5", level: "high" } });
    commitAll(root, "a");
    const r = run(root);
    expect(r.status).not.toBe(0);
    expect(r.status).toBe(1);
    expect(r.stderr).toContain("resolver/standard|@fast");
  });

  it("(b) the same change with the id listed under reason 1-4 passes", () => {
    const root = repo();
    write(root, GOLDEN, { "resolver/standard|@fast": { model: "anthropic/claude-haiku-4-5", level: "high" } });
    write(root, DIVERGENCES, { "resolver/standard|@fast": 3 });
    commitAll(root, "b");
    const r = run(root);
    expect(r.stderr).toBe("");
    expect(r.status).toBe(0);
  });

  it("(c) an edit to the assertGolden helper fails", () => {
    const root = repo();
    write(root, HELPER, "export function assertGolden() { /* looser */ }\n");
    commitAll(root, "c");
    const r = run(root);
    expect(r.status).toBe(1);
    expect(r.stderr).toContain(HELPER);
  });

  it("(d) an edit to the alias-parity.json corpus fails", () => {
    const root = repo();
    write(root, CORPUS, { refs: ["@fast", "@planning"] });
    commitAll(root, "d");
    const r = run(root);
    expect(r.status).toBe(1);
    expect(r.stderr).toContain(CORPUS);
  });

  it("(e) a divergence entry with reason 5 fails", () => {
    const root = repo();
    write(root, DIVERGENCES, { "resolver/standard|@fast": 5 });
    commitAll(root, "e");
    const r = run(root);
    expect(r.status).toBe(1);
    expect(r.stderr).toContain("reason 5");
  });

  it("a new case id is allowed; a removed one fails", () => {
    const root = repo();
    write(root, GOLDEN, {
      "resolver/standard|@fast": { model: "anthropic/claude-haiku-4-5", level: "low" },
      "resolver/standard|@planning": { model: "anthropic/claude-opus-4-5" },
    });
    commitAll(root, "add");
    expect(run(root).status).toBe(0);
    write(root, GOLDEN, { "resolver/standard|@planning": { model: "anthropic/claude-opus-4-5" } });
    commitAll(root, "remove");
    const r = run(root);
    expect(r.status).toBe(1);
    expect(r.stderr).toContain("resolver/standard|@fast");
  });

  it("first creation of the guarded files and goldens passes", () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "golden-gate-"));
    tmpDirs.push(root);
    git(root, "init", "-q");
    write(root, "README.md", "x\n");
    commitAll(root, "empty base");
    write(root, HELPER, "export function assertGolden() {}\n");
    write(root, CORPUS, { refs: [] });
    write(root, DIVERGENCES, {});
    write(root, GOLDEN, { "resolver/x|@y": 1 });
    commitAll(root, "create");
    expect(run(root).status).toBe(0);
  });

  it("an unknown base ref is a script error (exit 2)", () => {
    const root = repo();
    const r = spawnSync(process.execPath, [SCRIPT, "--root", root, "--base", "no-such-ref"], { encoding: "utf8" });
    expect(r.status).toBe(2);
  });
});
