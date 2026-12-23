/**
 * site-legal-placeholders.test.ts — change ship-google-builtin-app, tasks 1.3–1.6
 * (test-plan E19–E22). `site/build.mjs --strict` refuses to publish a policy page
 * that still carries a `[[…]]` legal placeholder; the plain build only warns; the
 * deploy workflow runs the strict build. Builds run against a temp copy of the
 * buildable `site/` entries, so the real `site/dist/` is never touched.
 */

import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import url from "node:url";
import { afterEach, describe, expect, it } from "vitest";

const __dirname = path.dirname(url.fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "..", "..", "..", "..");
const SITE = path.join(REPO_ROOT, "site");
/** What build.mjs reads (ENTRIES + public/ + csp.mjs). design-scratch/ is skipped: 236 MB. */
const COPY = ["build.mjs", "csp.mjs", "index.html", "404.html", "privacy.html", "terms.html", "oauth", "field.js", "webgl.js", "gol.js", "media", "vendor", "public"];

const temps: string[] = [];
afterEach(() => {
  for (const t of temps.splice(0)) fs.rmSync(t, { recursive: true, force: true });
});

function siteCopy(edit?: (dir: string) => void): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "site-legal-"));
  temps.push(dir);
  for (const e of COPY) fs.cpSync(path.join(SITE, e), path.join(dir, e), { recursive: true });
  edit?.(dir);
  return dir;
}

const build = (dir: string, ...args: string[]) =>
  spawnSync(process.execPath, ["build.mjs", ...args], { cwd: dir, encoding: "utf8" });

const withPlaceholder = (dir: string) => {
  const p = path.join(dir, "privacy.html");
  fs.writeFileSync(p, fs.readFileSync(p, "utf8").replace("<h1>", "<p>Effective date: [[YYYY-MM-DD]]</p><h1>"));
};

describe("site build — legal placeholders", () => {
  it("E19 --strict fails on a [[placeholder]] in privacy.html and publishes nothing", () => {
    const dir = siteCopy(withPlaceholder);
    const r = build(dir, "--strict");
    expect(r.status).not.toBe(0);
    expect(r.stderr).toContain("privacy.html");
    expect(fs.existsSync(path.join(dir, "dist")) && fs.readdirSync(path.join(dir, "dist")).length).toBeFalsy();
  }, 60_000);

  it("E20 the plain build only warns, naming the page", () => {
    const dir = siteCopy(withPlaceholder);
    const r = build(dir);
    expect(r.status).toBe(0);
    expect(r.stdout + r.stderr).toMatch(/WARNING privacy\.html/);
  }, 60_000);

  it("E21 --strict passes on clean policy pages even if another page has a [[ literal", () => {
    const dir = siteCopy((d) => {
      const p = path.join(d, "index.html");
      fs.writeFileSync(p, fs.readFileSync(p, "utf8").replace("</body>", "<!-- [[1,2]] --></body>"));
    });
    const r = build(dir, "--strict");
    expect(r.status, r.stderr).toBe(0);
  }, 60_000);

  it("E22 the deploy workflow runs the strict build", () => {
    const wf = fs.readFileSync(path.join(REPO_ROOT, ".github/workflows/deploy-site.yml"), "utf8");
    const step = wf.match(/- name: Build\n\s+run: ([^\n]+)/);
    expect(step?.[1]).toContain("--strict");
  });

  it("the published policy pages carry no placeholder", () => {
    for (const page of ["privacy.html", "terms.html"]) {
      expect(fs.readFileSync(path.join(SITE, page), "utf8"), page).not.toContain("[[");
    }
  });
});
