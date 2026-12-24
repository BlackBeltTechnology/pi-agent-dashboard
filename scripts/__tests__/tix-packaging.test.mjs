// ticket-handler-cli: what a user of @blackbelt-technology/tix gets from npm. Both tarballs are packed for real and
// installed into a scratch project. The package is published by hand, so CI is the only place this is checked.
//
// ci-level, behind RUN_CI_SCENARIOS=1: it packs, and installs from the registry.
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const CI_SCENARIOS = process.env.RUN_CI_SCENARIOS === "1";
const ROOT = join(import.meta.dirname, "..", "..");
const PKG = join(ROOT, "packages", "tix");
const NAME = "@blackbelt-technology/tix";

describe.skipIf(!CI_SCENARIOS)("tix package", () => {
  let scratch = "";
  /** Paths in the tarball. */
  let files = [];
  const env = { ...process.env, NODE_OPTIONS: "", TIX_NO_UPDATE_CHECK: "1" };
  const tix = (...args) => execFileSync(join(scratch, "node_modules", ".bin", "tix"), args, { cwd: scratch, env, encoding: "utf8" });
  const manifest = (name) => JSON.parse(readFileSync(join(scratch, "node_modules", name, "package.json"), "utf8"));

  beforeAll(() => {
    scratch = mkdtempSync(join(tmpdir(), "tix-pack-"));
    const tarballs = ["tix-api", "tix"].map((name) => {
      const out = execFileSync("npm", ["pack", "--json", "--pack-destination", scratch], { cwd: join(ROOT, "packages", name), encoding: "utf8" });
      // `prepack` prints before the JSON.
      const [pack] = JSON.parse(out.slice(out.indexOf("[\n")));
      files = pack.files.map((f) => f.path);
      return join(scratch, pack.filename);
    });
    writeFileSync(join(scratch, "package.json"), JSON.stringify({ name: "scratch", private: true }));
    execFileSync("npm", ["install", "--no-audit", "--no-fund", ...tarballs], { cwd: scratch, env, encoding: "utf8" });
  }, 300_000);
  afterAll(() => rmSync(scratch, { recursive: true, force: true }));

  it("ships the command, its schemas and the skill, and no source, test or AGENTS.md", () => {
    const tracked = execFileSync("git", ["ls-files", "bin", "cli-schemas", ".pi/skills"], { cwd: PKG, encoding: "utf8" })
      .split("\n")
      .filter((p) => p && !p.endsWith("AGENTS.md"));
    expect(tracked).toEqual(expect.arrayContaining(["bin/tix.mjs", "cli-schemas/show@1.json", ".pi/skills/ticket-cycle/SKILL.md"]));
    expect(files).toEqual(expect.arrayContaining([...tracked, "dist/cli/main.js", "dist/cli/update-check.js"]));
    expect(files.filter((f) => /AGENTS\.md$|__tests__|^src\/|test-support/.test(f))).toEqual([]);
  });

  it("runs with exactly its own version of the API", () => {
    const { version, dependencies } = manifest(NAME);
    expect(dependencies).toEqual({ "@blackbelt-technology/tix-api": version });
    expect(manifest("@blackbelt-technology/tix-api").version).toBe(version);
    expect(existsSync(join(scratch, "node_modules", NAME, "node_modules"))).toBe(false);
    expect(JSON.parse(tix("--version", "--json")).result.version).toBe(version);
  });

  it("resolves its schemas by path, and works", () => {
    const path = createRequire(join(scratch, "x.js")).resolve(`${NAME}/cli-schemas/show@1.json`);
    expect(JSON.parse(readFileSync(path, "utf8")).$id).toBe("show@1.json");
    execFileSync("git", ["init", "-q"], { cwd: scratch });
    tix("init", "--prefix", "T");
    expect(JSON.parse(tix("new", "Task", "Fix the login", "--as", "pi-agent", "--json")).result.key).toBe("T-1");
    expect(tix("list")).toContain("Fix the login");
  });
});
