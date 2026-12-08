/**
 * Repo wiring for the omni-embed package: the bin shim is declared and executable, the quick-tier
 * requirements are pinned exactly and mirror pyproject, the deep tier stays out of the quick tier, the
 * root vitest config collects the package and the lockfile carries its importer.
 * See change: add-omni-embedding-retrieval.
 */
import { accessSync, constants, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const PKG = resolve(fileURLToPath(new URL("../..", import.meta.url)));
const REPO = resolve(PKG, "..", "..");
const read = (...p: string[]) => readFileSync(join(...p), "utf8");
const pkg = JSON.parse(read(PKG, "package.json"));
const reqLines = (f: string) =>
  read(PKG, f)
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith("#"));

describe("omni-embed wiring", () => {
  it("is a public library with the pi-omni-embed bin", () => {
    expect(pkg.name).toBe("@blackbelt-technology/pi-dashboard-omni-embed");
    expect(pkg.publishConfig.access).toBe("public");
    expect(pkg.bin).toEqual({ "pi-omni-embed": "./bin/pi-omni-embed.mjs" });
    if (process.platform !== "win32") accessSync(join(PKG, "bin", "pi-omni-embed.mjs"), constants.X_OK);
  });

  it("ships the python sources and lockfile but not tests, and keeps README.md", () => {
    expect(pkg.files).toEqual(expect.arrayContaining(["bin/", "lib/", "pyproject.toml", "uv.lock", "README.md"]));
    expect(pkg.files.some((f: string) => f.startsWith("tests") || f.startsWith("src"))).toBe(false);
  });

  it("quick-tier requirements are exact pins that match pyproject dependencies", () => {
    const core = reqLines("requirements-core.txt");
    expect(core.length).toBeGreaterThan(0);
    for (const line of core) expect(line, line).toMatch(/^[A-Za-z0-9._-]+==[0-9A-Za-z.]+$/);
    const deps = read(PKG, "pyproject.toml").match(/^dependencies = \[(.*)\]$/m)?.[1] ?? "";
    for (const line of core) expect(deps, line).toContain(`"${line}"`);
  });

  it("the deep tier carries torch + transformers 5.3 and the quick tier carries neither", () => {
    const deep = reqLines("requirements-deep.txt");
    expect(deep).toEqual(expect.arrayContaining(["torch==2.11.*", "transformers==5.3.0"]));
    expect(reqLines("requirements-core.txt").join("\n")).not.toMatch(/torch|transformers/);
    expect(read(PKG, "pyproject.toml")).toMatch(/^dependencies = \["jinja2==[0-9.]+"\]$/m);
  });

  it("root vitest.config.ts collects the package and pnpm-lock.yaml has the importer", () => {
    expect(read(REPO, "vitest.config.ts")).toMatch(/"packages\/omni-embed"/);
    expect(read(REPO, "pnpm-lock.yaml")).toMatch(/^ {2}packages\/omni-embed:/m);
  });
});
