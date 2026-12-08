/**
 * site-docs-link-contract.test.ts — static contracts for change
 * add-public-docs-animated-tutorials, group 9 (test-plan E35, E36).
 * Reads `site/index.html` with `fs` + regex (no DOM lib), following
 * site-seo-contract.test.ts.
 *
 *   E35 header actions hold the Docs link (named "Docs", outside <nav>);
 *       `.tt` declares `flex-shrink: 0`
 *   E36 `cd site && npm run build` exits 0 with no docs build present
 *
 * NOT covered (rendered, test-plan F20): visibility/focus at 360–1440px,
 * `.tt` intrinsic width — `site/design-scratch/scripts/shoot.mjs --audit`.
 */

import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import url from "node:url";
import { describe, expect, it } from "vitest";

const __dirname = path.dirname(url.fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "..", "..", "..", "..");
const read = (p: string) => fs.readFileSync(path.join(REPO_ROOT, p), "utf8");

const DOCS_URL = "https://pi-dashboard.dev/docs/";
const html = read("site/index.html");

/** Inner markup of the `<div class="wrap nav">` header row (the header actions
 *  live directly in it, next to `<nav>`). */
function headerRow(): string {
  const start = html.search(/<div class="wrap nav">/);
  if (start === -1) throw new Error('no <div class="wrap nav"> header row');
  const end = html.indexOf("</header>", start);
  return html.slice(start, end);
}

/** Header row with the in-page `<nav>…</nav>` removed. */
const outsideNav = (s: string) => s.replace(/<nav\b[\s\S]*?<\/nav>/g, "");

/** Accessible name of an `<a>`: aria-label, else its text content. */
function accessibleName(openTag: string, inner: string): string {
  const label = openTag.match(/\baria-label="([^"]*)"/)?.[1];
  if (label) return label.trim();
  return inner
    .replace(/<svg\b[\s\S]*?<\/svg>/g, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

describe("landing page Docs link (E35)", () => {
  it("header actions hold a Docs link named 'Docs', outside <nav>", () => {
    const row = headerRow();
    const links = [...outsideNav(row).matchAll(/(<a\b[^>]*>)([\s\S]*?)<\/a>/g)].filter((m) =>
      new RegExp(`\\bhref="${DOCS_URL.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}"`).test(m[1]),
    );
    expect(links).toHaveLength(1);
    expect(accessibleName(links[0][1], links[0][2])).toBe("Docs");
    // and it is NOT one of the in-page <nav> links
    const navInner = row.match(/<nav\b[\s\S]*?<\/nav>/)?.[0] ?? "";
    expect(navInner).not.toContain(DOCS_URL);
  });

  it("Docs link precedes Discord and sheds its label like the other icon buttons", () => {
    const row = headerRow();
    expect(row.indexOf(DOCS_URL)).toBeGreaterThan(-1);
    expect(row.indexOf(DOCS_URL)).toBeLessThan(row.indexOf("discord.gg"));
    const tag = row.match(new RegExp(`<a\\b[^>]*href="${DOCS_URL}"[^>]*>`))?.[0] ?? "";
    expect(tag).toMatch(/class="[^"]*\bic\b[^"]*"/);
    expect(row).toMatch(new RegExp(`href="${DOCS_URL}"[^>]*>[\\s\\S]*?<span class="lbl">Docs</span>`));
  });

  it(".tt (theme toggle) declares flex-shrink: 0", () => {
    const rule = html.match(/(?:^|\n)\s*\.tt\s*\{([^}]*)\}/)?.[1] ?? "";
    expect(rule).toMatch(/flex-shrink\s*:\s*0\b/);
  });
});

describe("site build independent of the docs build (E36)", () => {
  it("`npm run build` exits 0 with no docs build present", () => {
    // packages/docs-site is never a build input of site/ (ENTRIES allowlist),
    // so the absolute Docs URL must be treated as external.
    const out = execFileSync("npm", ["run", "build"], {
      cwd: path.join(REPO_ROOT, "site"),
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
    });
    expect(out).not.toMatch(/references missing files/);
    expect(out).toMatch(/local refs all resolved/);
  }, 60_000);
});
