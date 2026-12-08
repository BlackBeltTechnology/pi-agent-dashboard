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

function build(root: string, outDir: string): { status: number | null; output: string } {
  const astro = spawnSync(process.execPath, [ASTRO_BIN, "build", "--root", root, "--outDir", outDir], {
    // vitest sets NODE_ENV=test, which changes Astro's inline script output and
    // therefore the CSP hashes; build exactly like the deploy does.
    cwd: root, encoding: "utf8", env: { ...process.env, NODE_ENV: "production" },
  });
  if (astro.status !== 0) return { status: astro.status, output: `${astro.stdout}\n${astro.stderr}` };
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

const htmlFiles = (dir: string): string[] =>
  readdirSync(dir).flatMap((e) => {
    const p = join(dir, e);
    return statSync(p).isDirectory() ? htmlFiles(p) : p.endsWith(".html") ? [p] : [];
  });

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
});
