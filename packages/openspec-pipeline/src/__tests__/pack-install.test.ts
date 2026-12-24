/**
 * The published tarball runs outside the monorepo (SEAM-C, S3, L2): `npm pack` → install into an
 * empty temp dir that is NOT under the repo → the bin resolves its own files and `yaml` (the only
 * runtime dependency) from the tarball, with no tsx and no workspace package.
 * Pattern: packages/kb seed-worktree.test.ts (real temp dir). Needs registry access for `yaml`.
 * See change: add-portable-openspec-pipeline (test-plan #S3).
 */
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ensureDist, PKG_DIR, REPO_ROOT } from "./helpers/dist.ts";

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "pack-install-"));
const installDir = path.join(tmp, "consumer");
const projectDir = path.join(tmp, "project");
const BIN = path.join(installDir, "node_modules", ".bin", "openspec-pipeline");

const sh = (cmd: string, args: string[], cwd: string) => spawnSync(cmd, args, { cwd, encoding: "utf8", timeout: 170_000 });

beforeAll(() => {
  ensureDist();
  fs.mkdirSync(installDir, { recursive: true });
  fs.mkdirSync(projectDir, { recursive: true });
  fs.writeFileSync(path.join(installDir, "package.json"), JSON.stringify({ name: "consumer", private: true }));
  // --ignore-scripts: dist/ is already built (no prepare/prepack inside the packed copy).
  const pack = sh("npm", ["pack", "--ignore-scripts", "--json", "--pack-destination", tmp], PKG_DIR);
  expect(pack.status, pack.stderr).toBe(0);
  // `npm pack --json` prints an array on npm ≤11 and an object keyed by package name on npm 12.
  const parsed = JSON.parse(pack.stdout) as { filename: string }[] | Record<string, { filename: string }>;
  const info = Array.isArray(parsed) ? parsed[0] : Object.values(parsed)[0];
  const tarball = path.join(tmp, info!.filename);
  const install = sh("npm", ["install", "--no-audit", "--no-fund", "--ignore-scripts", tarball], installDir);
  expect(install.status, install.stderr).toBe(0);
});
afterAll(() => fs.rmSync(tmp, { recursive: true, force: true }));

describe("S3 pack + install outside the monorepo", () => {
  it("the install dir is outside the repo", () => {
    expect(path.relative(REPO_ROOT, installDir).startsWith("..")).toBe(true);
  });

  it("the tarball ships dist/ and the bin link exists", () => {
    expect(fs.existsSync(path.join(installDir, "node_modules/@blackbelt-technology/pi-dashboard-openspec-pipeline/dist/cli.js"))).toBe(true);
    expect(fs.existsSync(BIN)).toBe(true);
  });

  it("config --json runs (no module-not-found) and exits 3 without a config", () => {
    const r = sh(process.execPath, [BIN, "config", "--json"], projectDir);
    expect(r.stderr + r.stdout).not.toMatch(/Cannot find module|ERR_MODULE_NOT_FOUND/);
    expect(r.status).toBe(3);
  });

  it("deps-gate --change x runs (yaml resolves from the tarball's dependency) and prints a verdict JSON", () => {
    const r = sh(process.execPath, [BIN, "deps-gate", "--change", "x"], projectDir);
    expect(r.stderr + r.stdout).not.toMatch(/Cannot find module|ERR_MODULE_NOT_FOUND/);
    expect(r.status).toBe(0);
    expect(JSON.parse(r.stdout)).toMatchObject({ status: expect.stringMatching(/^(ok|warn|blocked)$/), mode: expect.stringMatching(/^(online|offline)$/) });
  });

  it("a subcommand that imports the vendored copy and yaml works from the tarball (manifest parse)", () => {
    fs.writeFileSync(path.join(projectDir, "test-plan.md"), "| id | requirement | technique | level | disposition |\n|---|---|---|---|---|\n| E1 | R | BVA | L1 | automated |\n");
    const r = sh(process.execPath, [BIN, "manifest", "parse", "test-plan.md"], projectDir);
    expect(r.status, r.stderr).toBe(0);
    expect(JSON.parse(r.stdout)).toEqual([{ id: "E1", level: "L1", disposition: "automated" }]);
  });

  // guard-task-ticks #E24. pi loads extensions with jiti, so the installed file is loaded the same way,
  // in a child process whose cwd and module paths lie outside the repo (jiti itself comes from the repo).
  it("the file named in pi.extensions loads and registers the tick guard's three handlers", () => {
    const pkgDir = path.join(installDir, "node_modules/@blackbelt-technology/pi-dashboard-openspec-pipeline");
    const entries = (JSON.parse(fs.readFileSync(path.join(pkgDir, "package.json"), "utf8")) as { pi: { extensions?: string[] } }).pi.extensions ?? [];
    expect(entries).toHaveLength(1);
    const script = `
      const { createJiti } = require(${JSON.stringify(createRequire(import.meta.url).resolve("jiti"))});
      const events = [];
      createJiti(process.cwd() + "/").import(${JSON.stringify(path.join(pkgDir, entries[0] as string))}, { default: true })
        .then((extension) => { extension({ on: (name) => events.push(name) }); console.log(JSON.stringify(events)); });
    `;
    const r = sh(process.execPath, ["-e", script], projectDir);
    expect(r.status, r.stderr).toBe(0);
    expect(JSON.parse(r.stdout)).toEqual(["tool_call", "tool_result", "tool_execution_end"]);
  });
});
