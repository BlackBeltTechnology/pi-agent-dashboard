/**
 * `scripts/tsc7-context-manager.mjs` fails closed: it prints `ok` only when the
 * compiler really ran (test-plan E1, X1–X3).
 * Each case runs copies of the check and the real wrapper in `<temp>/scripts/`
 * against a stand-in `<temp>/node_modules/typescript-7`.
 * Pattern: tsc7-wrapper.test.mjs E4.
 * See change: upgrade-typescript-7 (design D3).
 */
import { spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";

const SCRIPTS = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

const FOREIGN = "packages/kb-extension/src/a.ts(1,2): error TS2322: foreign.";
const OWN = "packages/context-manager/src/b.ts(3,4): error TS2345: own.";
const NO_LOCATION = "error TS5058: The specified path does not exist: 'x'.";

const dirs = [];
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

/**
 * Run the copied check. `compiler` is the stand-in's behaviour (omit it for "alias not installed").
 * The stand-in writes with `writeSync`, so output is out before it exits or dies.
 */
function check(compiler) {
  const root = mkdtempSync(path.join(tmpdir(), "tsc7-cm-"));
  dirs.push(root);
  mkdirSync(path.join(root, "scripts"));
  for (const f of ["tsc7.mjs", "tsc7-context-manager.mjs"]) copyFileSync(path.join(SCRIPTS, f), path.join(root, "scripts", f));
  if (compiler) {
    const { stdout = [], stderr = [], status = 0, signal } = compiler;
    const pkg = path.join(root, "node_modules", "typescript-7");
    mkdirSync(pkg, { recursive: true });
    writeFileSync(path.join(pkg, "package.json"), JSON.stringify({ name: "typescript-7", bin: { tsc: "tsc.cjs" } }));
    writeFileSync(
      path.join(pkg, "tsc.cjs"),
      [
        'const { writeSync } = require("node:fs");',
        ...stdout.map((l) => `writeSync(1, ${JSON.stringify(`${l}\n`)});`),
        ...stderr.map((l) => `writeSync(2, ${JSON.stringify(`${l}\n`)});`),
        signal ? `process.kill(process.pid, ${JSON.stringify(signal)}); setInterval(() => {}, 1000);` : `process.exit(${status});`,
      ].join("\n"),
    );
  }
  const r = spawnSync(process.execPath, [path.join(root, "scripts", "tsc7-context-manager.mjs")], { cwd: root, encoding: "utf8" });
  return { status: r.status, out: r.stdout + r.stderr };
}

const OK = /tsc7-context-manager: ok/;
function expectFailure(r, ...texts) {
  expect(r.status, r.out).toBe(1);
  expect(r.out).not.toMatch(OK);
  for (const t of texts) expect(r.out).toContain(t);
}
function expectOk(r) {
  expect(r.status, r.out).toBe(0);
  expect(r.out).toMatch(OK);
}

describe("compiler is missing (X1)", () => {
  it("fails and names the alias and `pnpm install`", () => {
    expectFailure(check(), "typescript-7", "pnpm install");
  });
});

describe("compiler crashes (X2)", () => {
  const panic = { stderr: ["panic: boom"], status: 2 };
  it("(a) panic without diagnostics", () => {
    expectFailure(check(panic), "panic: boom");
  });
  it("(b) panic after another package's diagnostic", () => {
    expectFailure(check({ ...panic, stdout: [FOREIGN] }), "panic: boom");
  });
  // Windows reports no signal for a killed process.
  it.skipIf(process.platform === "win32")("(c) SIGKILL after another package's diagnostic", () => {
    expectFailure(check({ stdout: [FOREIGN], signal: "SIGKILL" }), "SIGKILL");
  });
});

describe("diagnostic without a file location (X3)", () => {
  it("(a) alone", () => {
    expectFailure(check({ stdout: [NO_LOCATION], status: 2 }), NO_LOCATION);
  });
  it("(b) with another package's diagnostic", () => {
    expectFailure(check({ stdout: [FOREIGN, NO_LOCATION], status: 2 }), NO_LOCATION);
  });
});

describe("located diagnostics (E1)", () => {
  it("(a) clean run is ok", () => {
    expectOk(check({}));
  });
  it("(b) only another package's diagnostic is ok", () => {
    expectOk(check({ stdout: [FOREIGN], status: 2 }));
  });
  it("(c) an own diagnostic fails and is printed", () => {
    expectFailure(check({ stdout: [FOREIGN, OWN], status: 2 }), OWN);
  });
});
