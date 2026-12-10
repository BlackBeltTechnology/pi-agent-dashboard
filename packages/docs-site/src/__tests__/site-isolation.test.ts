import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const PKG = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const REPO = join(PKG, "..", "..");

describe("repo config files", () => {
  it("E19 the landing page stays framework-free and independent of the docs package", () => {
    const pkg = JSON.parse(readFileSync(join(REPO, "site", "package.json"), "utf8"));
    expect(pkg.dependencies ?? {}).toEqual({});
    expect(pkg.devDependencies ?? {}).toEqual({});
    expect(readFileSync(join(REPO, "site", "build.mjs"), "utf8")).not.toMatch(/docs-site/);
  });

  it("E34 recorded frames are LFS-tracked, the manifest is not, and no PNG screenshot tree remains", () => {
    const attr = (path: string) =>
      execFileSync("git", ["check-attr", "filter", "--", path], { cwd: REPO, encoding: "utf8" }).trim();
    expect(attr("packages/docs-site/frames/sessions/desktop-dark-1.html")).toBe("packages/docs-site/frames/sessions/desktop-dark-1.html: filter: lfs");
    expect(attr("packages/docs-site/frames/css/abc.css")).toBe("packages/docs-site/frames/css/abc.css: filter: lfs");
    // The build reads the manifest, so it must stay plain text.
    expect(attr("packages/docs-site/frames/manifest.json")).not.toMatch(/filter: lfs$/);
    expect(existsSync(join(PKG, "public", "screenshots"))).toBe(false);
  });
});
