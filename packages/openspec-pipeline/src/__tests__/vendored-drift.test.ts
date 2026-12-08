/**
 * Vendored-copy drift (SEAM-C, S5): `scripts/sync-vendored.mjs --check` compares the
 * generated `src/vendored/*` against `packages/shared/src`. The shared sources are copied to
 * a temp dir and mutated there; the committed tree is never touched.
 * See change: add-portable-openspec-pipeline (test-plan #S5, design D2/D7).
 */
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { REPO_ROOT } from "./helpers/dist.ts";

const SCRIPT = path.join(REPO_ROOT, "scripts", "sync-vendored.mjs");
const SHARED_SRC = path.join(REPO_ROOT, "packages", "shared", "src");
const SOURCES = ["openspec-dependencies.ts", "types.ts", "worktree-init-hook.ts"];

const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "vendored-drift-"));
afterAll(() => fs.rmSync(tmpRoot, { recursive: true, force: true }));

let n = 0;
/** A fresh copy of the shared sources the vendoring reads. */
function sharedCopy(): string {
  const dir = path.join(tmpRoot, `shared-${n++}`);
  fs.mkdirSync(dir, { recursive: true });
  for (const f of SOURCES) fs.copyFileSync(path.join(SHARED_SRC, f), path.join(dir, f));
  return dir;
}

const check = (...args: string[]) => spawnSync(process.execPath, [SCRIPT, "--check", ...args], { cwd: REPO_ROOT, encoding: "utf8" });

describe("S5 vendored copy drift", () => {
  it("the committed vendored copies match packages/shared/src (exit 0)", () => {
    const r = check();
    expect(r.status, r.stderr).toBe(0);
  });

  it("untouched copies of the shared sources → exit 0", () => {
    const r = check("--src", sharedCopy());
    expect(r.status, r.stderr).toBe(0);
  });

  it("openspec-dependencies.ts + one appended comment line → non-zero, names the drifted vendored file only", () => {
    const src = sharedCopy();
    fs.appendFileSync(path.join(src, "openspec-dependencies.ts"), "// drift\n");
    const r = check("--src", src);
    expect(r.status).not.toBe(0);
    expect(r.stderr).toContain("src/vendored/openspec-dependencies.ts");
    expect(r.stderr).not.toContain("worktree-init-hook.ts");
    expect(r.stderr).not.toContain("dependency-types.ts");
  });

  it("the hookDefHash source + one appended comment line → non-zero, names worktree-init-hook.ts only", () => {
    const src = sharedCopy();
    fs.appendFileSync(path.join(src, "worktree-init-hook.ts"), "// drift\n");
    const r = check("--src", src);
    expect(r.status).not.toBe(0);
    expect(r.stderr).toContain("src/vendored/worktree-init-hook.ts");
    expect(r.stderr).not.toContain("openspec-dependencies.ts");
  });

  it("a changed dependency type in types.ts → non-zero, names dependency-types.ts", () => {
    const src = sharedCopy();
    const f = path.join(src, "types.ts");
    fs.writeFileSync(f, fs.readFileSync(f, "utf8").replace('"inferred-capability"', '"inferred-cap"'));
    const r = check("--src", src);
    expect(r.status).not.toBe(0);
    expect(r.stderr).toContain("src/vendored/dependency-types.ts");
  });

  it("a missing vendored output counts as drift (checked against an empty --out dir)", () => {
    const out = path.join(tmpRoot, "empty-out");
    fs.mkdirSync(out);
    const r = check("--out", out);
    expect(r.status).not.toBe(0);
    expect(r.stderr).toContain("openspec-dependencies.ts");
  });

  it("a non-check run writes the three files into --out and a following --check passes", () => {
    const out = path.join(tmpRoot, "written-out");
    const w = spawnSync(process.execPath, [SCRIPT, "--out", out], { cwd: REPO_ROOT, encoding: "utf8" });
    expect(w.status, w.stderr).toBe(0);
    expect(fs.readdirSync(out).sort()).toEqual(["dependency-types.ts", "openspec-dependencies.ts", "worktree-init-hook.ts"]);
    expect(check("--out", out).status).toBe(0);
  });
});
