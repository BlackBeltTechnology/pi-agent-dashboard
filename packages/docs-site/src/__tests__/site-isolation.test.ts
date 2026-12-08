import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const REPO = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "..");

describe("repo config files", () => {
  it("E19 the landing page stays framework-free and independent of the docs package", () => {
    const pkg = JSON.parse(readFileSync(join(REPO, "site", "package.json"), "utf8"));
    expect(pkg.dependencies ?? {}).toEqual({});
    expect(pkg.devDependencies ?? {}).toEqual({});
    expect(readFileSync(join(REPO, "site", "build.mjs"), "utf8")).not.toMatch(/docs-site/);
  });

  it("E12 docs screenshots are LFS-tracked", () => {
    const out = execFileSync("git", ["check-attr", "filter", "--", "packages/docs-site/public/screenshots/desktop-dark/x.png"], {
      cwd: REPO, encoding: "utf8",
    });
    expect(out.trim()).toBe("packages/docs-site/public/screenshots/desktop-dark/x.png: filter: lfs");
  });
});
