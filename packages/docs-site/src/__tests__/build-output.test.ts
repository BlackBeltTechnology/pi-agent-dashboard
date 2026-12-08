/**
 * Built docs output (seam: built docs output). Builds the real package once and
 * two deliberately broken copies. Default lane, NOT slow tier: ~6 s alone, under
 * the 10 s slow-tier admission bar (docs/ci.md "Slow tier").
 */

import { spawnSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { REGISTRY } from "../docs-registry.js";

const PKG = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
// Copies must live under the package so bare imports resolve through node_modules.
const SCRATCH = join(PKG, ".test-build");
const ASTRO_BIN = join(dirname(createRequire(join(PKG, "package.json")).resolve("astro/package.json")), "bin", "astro.mjs");

/** Env for a child build: vitest leaks BASE_URL/MODE/DEV/PROD/SSR into process.env, which would override the config's `base`. */
function buildEnv(): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { ...process.env, NODE_ENV: "production" };
  for (const k of ["BASE_URL", "MODE", "DEV", "PROD", "SSR"]) delete env[k];
  return env;
}

function build(root: string, outDir: string): { status: number | null; output: string } {
  const astro = spawnSync(process.execPath, [ASTRO_BIN, "build", "--root", root, "--outDir", outDir], {
    // vitest sets NODE_ENV=test, which changes Astro's inline script output and
    // therefore the CSP hashes; build exactly like the deploy does.
    cwd: root, encoding: "utf8", env: buildEnv(),
  });
  if (astro.status !== 0) return { status: astro.status, output: `${astro.stdout}\n${astro.stderr}` };
  // Same order as the package `build` script: astro build -> copy frames -> csp.mjs.
  const copy = spawnSync(process.execPath, [join(PKG, "scripts", "copy-frames.mjs"), outDir, join(root, "frames")], { encoding: "utf8" });
  if (copy.status !== 0) return { status: copy.status, output: `${copy.stdout}\n${copy.stderr}` };
  const csp = spawnSync(process.execPath, [join(PKG, "scripts", "csp.mjs"), outDir], { encoding: "utf8" });
  return { status: csp.status, output: `${csp.stdout}\n${csp.stderr}` };
}

function copyPackage(name: string): string {
  const root = join(SCRATCH, name);
  rmSync(root, { recursive: true, force: true });
  mkdirSync(root, { recursive: true });
  for (const entry of ["astro.config.ts", "package.json", "src", "public"]) cpSync(join(PKG, entry), join(root, entry), { recursive: true });
  return root;
}

/** Built pages; `frames/` is standalone recorded frames with their own CSP, not pages. */
const htmlFiles = (dir: string, top = dir): string[] =>
  readdirSync(dir).flatMap((e) => {
    const p = join(dir, e);
    if (p === join(top, "frames")) return [];
    return statSync(p).isDirectory() ? htmlFiles(p, top) : p.endsWith(".html") ? [p] : [];
  });

const pair = (target: string, vp: string, n: number) => ({ dark: `${target}/${vp}-dark-${n}.html`, light: `${target}/${vp}-light-${n}.html` });
/** Minimal frame manifest: a still, a cutout, and a walk (2 steps + outcome) with a mobile still. */
function fixtureManifest(): { files: Record<string, string>; targets: Record<string, Record<string, unknown>> } {
  return {
    files: {},
    targets: {
      "still-a": { desktop: { width: 1440, height: 900, frames: [{ files: pair("still-a", "desktop", 1) }] } },
      "cutout-a": {
        desktop: { width: 1440, height: 900, crop: { x: 300, y: 150, w: 900, h: 500 }, frames: [{ files: pair("cutout-a", "desktop", 1) }] },
      },
      "walk-a": {
        desktop: {
          width: 1440, height: 900,
          frames: [
            { files: pair("walk-a", "desktop", 1), caption: "Open the project", focus: { x: 100, y: 100, w: 200, h: 50 } },
            { files: pair("walk-a", "desktop", 2), caption: "Send the prompt", focus: { x: 600, y: 400, w: 300, h: 80 } },
            { files: pair("walk-a", "desktop", 3), caption: "The reply appears" },
          ],
        },
        mobile: { width: 390, height: 844, frames: [{ files: pair("walk-a", "mobile", 1) }] },
      },
    },
  };
}

const POINTER = "version https://git-lfs.github.com/spec/v1\noid sha256:0000000000000000000000000000000000000000000000000000000000000000\nsize 123\n";
/** Write `frames/` under a scratch root: manifest as JSON, every listed file as LFS pointer text. */
function writeFrames(root: string, manifest = fixtureManifest()): void {
  const dir = join(root, "frames");
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "manifest.json"), JSON.stringify(manifest, null, 2));
  for (const vps of Object.values(manifest.targets)) {
    for (const entry of Object.values(vps) as { frames: { files: Record<string, string | undefined> }[] }[]) {
      for (const f of entry.frames) for (const file of Object.values(f.files)) {
        if (!file) continue;
        mkdirSync(dirname(join(dir, file)), { recursive: true });
        writeFileSync(join(dir, file), POINTER);
      }
    }
  }
}

const FRAME_PAGE = (body: string) =>
  `---\ntitle: Frames fixture\n---\nimport Frame from '../../../components/Frame.astro';\nimport Walk from '../../../components/Walk.astro';\n\n${body}\n`;
const FIXTURE_BODY = [
  '<Frame name="still-a" alt="A still of the app" />',
  '<Frame name="cutout-a" alt="A cutout dialog" />',
  '<Walk name="walk-a" alt="A walk through sending a prompt" />',
].join("\n\n");

let out: string;
let main: { status: number | null; output: string };

beforeAll(() => {
  out = mkdtempSync(join(tmpdir(), "docs-build-"));
  main = build(PKG, out);
}, 240_000);

afterAll(() => {
  rmSync(SCRATCH, { recursive: true, force: true });
  rmSync(out, { recursive: true, force: true });
});

describe("built docs output", () => {
  it("builds", () => {
    expect(main.status, main.output).toBe(0);
  });

  it("E14 every page carries the CSP meta as the first child of <head>", () => {
    const pages = htmlFiles(out);
    expect(pages.length).toBeGreaterThan(30);
    for (const p of pages) {
      const head = readFileSync(p, "utf8").match(/<head\b[^>]*>([\s\S]{0,80})/i)?.[1] ?? "";
      expect(head.startsWith('<meta http-equiv="Content-Security-Policy"'), relative(out, p)).toBe(true);
    }
  });

  it("E9 a text-only feature page renders with no <img>", () => {
    const desktop = REGISTRY.find((f) => f.id === "desktop-app");
    expect(desktop?.shots).toEqual([]);
    const html = readFileSync(join(out, "getting-started", "desktop-app", "index.html"), "utf8");
    const content = html.match(/<main[\s\S]*<\/main>/i)?.[0] ?? "";
    expect(content).not.toMatch(/<img\b/i);
    expect(content).toMatch(/<h2[^>]*>What it does/);
  });

  it("E8 an unknown shot name fails the build naming page + shot", () => {
    const root = copyPackage("unknown-shot");
    writeFileSync(join(root, "src", "content", "docs", "tools", "editor.mdx"),
      "---\ntitle: Editor\n---\nimport ThemedShot from '../../../components/ThemedShot.astro';\n\n## X\n\n<ThemedShot name=\"nope\" alt=\"x\" />\n");
    const r = build(root, join(root, "dist"));
    expect(r.status).not.toBe(0);
    expect(r.output).toMatch(/unknown shot "nope" on \/docs\/tools\/editor/);
  }, 240_000);

  it("E8 a variant missing from the shot manifest fails the build naming it", () => {
    const root = copyPackage("missing-variant");
    const target = "tunnel-qr"; // both viewports
    // Real manifest minus exactly one variant of the target.
    const manifest = JSON.parse(readFileSync(join(PKG, "src", "shots-manifest.json"), "utf8")) as { images: Record<string, unknown> };
    delete manifest.images[`mobile-light/cutouts/${target}.png`];
    writeFileSync(join(root, "src", "shots-manifest.json"), JSON.stringify(manifest));
    writeFileSync(join(root, "src", "content", "docs", "mobile-sharing-settings", "share-remotely.mdx"),
      `---\ntitle: Share\n---\nimport ThemedShot from '../../../components/ThemedShot.astro';\n\n## X\n\n<ThemedShot name="${target}" alt="x" />\n`);
    const r = build(root, join(root, "dist"));
    expect(r.status).not.toBe(0);
    expect(r.output).toMatch(/missing variant mobile-light\/cutouts\/tunnel-qr\.png for shot "tunnel-qr"/);
  }, 240_000);

  describe("frame components (E29–E31)", () => {
    let root: string;
    let built: { status: number | null; output: string };
    let page: string;
    const pagePath = (r: string) => join(r, "dist", "tools", "frames-fixture", "index.html");

    beforeAll(() => {
      root = copyPackage("frames-ok");
      writeFrames(root); // LFS pointer text: E31
      writeFileSync(join(root, "src", "content", "docs", "tools", "frames-fixture.mdx"), FRAME_PAGE(FIXTURE_BODY));
      built = build(root, join(root, "dist"));
      page = built.status === 0 ? readFileSync(pagePath(root), "utf8") : "";
    }, 240_000);

    it("E31 builds with frames that are LFS pointer text, and publishes them unparsed", () => {
      expect(built.status, built.output).toBe(0);
      expect(readFileSync(join(root, "dist", "frames", "still-a", "desktop-dark-1.html"), "utf8")).toBe(POINTER);
      expect(readFileSync(join(root, "dist", "frames", "manifest.json"), "utf8")).toContain("still-a");
      // E14 over a dist that holds frames/: pages carry the CSP meta, frames are skipped (never parsed or rewritten).
      const pages = htmlFiles(join(root, "dist"));
      expect(pages.length).toBeGreaterThan(30);
      for (const p of pages) {
        expect(readFileSync(p, "utf8").match(/<head\b[^>]*>([\s\S]{0,80})/i)?.[1].startsWith('<meta http-equiv="Content-Security-Policy"'), relative(root, p)).toBe(true);
      }
    });

    it("E29 every iframe is script-less, out of the focus order and named by the alt text", () => {
      const iframes = page.match(/<iframe\b[^>]*>/g) ?? [];
      expect(iframes.length).toBe(2 + 2 + 2 + 2); // still, cutout, walk desktop, walk mobile — dark and light each
      for (const tag of iframes) {
        expect(tag, tag).toMatch(/\ssandbox="allow-same-origin"/);
        expect(tag, tag).not.toMatch(/allow-scripts/);
        expect(tag, tag).toMatch(/\stabindex="-1"/);
        expect(tag, tag).toMatch(/\sloading="lazy"/);
        expect(tag, tag).toMatch(/\stitle="(A still of the app|A cutout dialog|A walk through sending a prompt)"/);
        expect(tag, tag).toMatch(/\ssrc="\/docs\/frames\/[^"]+\.html"/);
      }
      expect(page.match(/<main[\s\S]*<\/main>/i)?.[0] ?? "").not.toMatch(/\.png/);
    });

    it("E29 each capture carries its own container ladder and iframe layout", () => {
      for (const cls of ["fr-still-a-desktop", "fr-cutout-a-desktop", "fr-walk-a-desktop", "fr-walk-a-mobile"]) {
        expect(page, cls).toContain(`.${cls}{`);
        expect(page, cls).toContain(`@container (min-width:160px){.${cls}{`);
        expect(page, cls).toContain(`.${cls} .frame-ifr{width:`);
      }
      expect(page).toContain(`@container (min-width:1440px){.fr-still-a-desktop{--s:1}}`);
      expect(page).toContain(`@container (min-width:900px){.fr-cutout-a-desktop{--s:1}}`); // display width = crop.w
      expect(page).toContain("translate(-300px,-150px)");
      expect(page).toContain(`@container (min-width:390px){.fr-walk-a-mobile{--s:1}}`);
    });

    it("E29 theme reveal, prefers-color-scheme fallback and viewport reveal rules are shipped", () => {
      const cssDir = join(root, "dist", "_astro");
      const css = readdirSync(cssDir).filter((f) => f.endsWith(".css")).map((f) => readFileSync(join(cssDir, f), "utf8")).join("\n").replace(/["'\s]/g, "");
      expect(css).toContain(":root[data-theme=light].frame-th-light{display:block}");
      expect(css).toContain(":root[data-theme=light].frame-th-dark{display:none}");
      expect(css).toMatch(/@media\(prefers-color-scheme:light\)\{:root:not\(\[data-theme\]\)\.frame-th-light\{display:block\}/);
      // The CSS minifier may rewrite `(max-width: 767px)` to the equivalent `(width <= 767px)`.
      expect(css).toMatch(/@media\((max-width:767px|width<=767px)\)\{\.frame-has-mobile\.frame-vp-desktop\{display:none\}/);
    });

    it("E29 walk captions are a real ordered list with the outcome last, visible without JS", () => {
      const ol = page.match(/<ol class="walk-captions">([\s\S]*?)<\/ol>/)?.[1] ?? "";
      const items = [...ol.matchAll(/<li\b[^>]*>([\s\S]*?)<\/li>/g)].map((m) => m[1].replace(/<[^>]+>/g, "").trim());
      expect(items).toEqual(["Open the project", "Send the prompt", "The reply appears"]);
      expect(page).toMatch(/<script[^>]*src="\/docs\/walk-player\.js"/);
      expect(page).toMatch(/<script[^>]*src="\/docs\/frame-fit\.js"/);
    });

    it("E30 an unknown capture name fails the build naming page and capture", () => {
      const bad = copyPackage("unknown-capture");
      writeFrames(bad);
      writeFileSync(join(bad, "src", "content", "docs", "tools", "frames-fixture.mdx"), FRAME_PAGE('<Frame name="nope" alt="x" />'));
      const r = build(bad, join(bad, "dist"));
      expect(r.status).not.toBe(0);
      expect(r.output).toMatch(/unknown capture "nope" on \/docs\/tools\/frames-fixture/);
    }, 240_000);

    it("E30 a mobile entry without its light frame fails the build naming page and capture", () => {
      const bad = copyPackage("missing-light-mobile");
      const m = fixtureManifest();
      delete (m.targets["walk-a"].mobile as { frames: { files: Record<string, string> }[] }).frames[0].files.light;
      writeFrames(bad, m);
      writeFileSync(join(bad, "src", "content", "docs", "tools", "frames-fixture.mdx"), FRAME_PAGE('<Walk name="walk-a" alt="x" />'));
      const r = build(bad, join(bad, "dist"));
      expect(r.status).not.toBe(0);
      expect(r.output).toMatch(/missing light frame for mobile viewport of capture "walk-a" on \/docs\/tools\/frames-fixture/);
    }, 240_000);
  });
});
