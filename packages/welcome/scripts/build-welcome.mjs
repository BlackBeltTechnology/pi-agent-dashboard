#!/usr/bin/env node
/**
 * Build the welcome tutorial: one single-file `index.html` per language, the `.pi/home.json`
 * marker and `version.json`, written into `packages/server/welcome/` (the dir the server ships
 * and copies to `~/.pi/dashboard/welcome` at boot — see `server/src/welcome/welcome-seed.ts`).
 *
 * Owns ONLY `{lang}/index.html`, `.pi/home.json`, `capture/run.mjs` and `version.json`; `shots/`
 * (the capture builder's output) is never touched. `version` = `<package version>+<content hash>`, so any
 * content change makes the boot copy replace the installed tutorial. `shotManifestVersion` (from
 * `capture/shots.manifest.ts`) lets the boot copy keep user-refreshed shots until the manifest changes (D6).
 * `capture/run.mjs` is the capture builder bundled to one file: the server's "Refresh screenshots" runs it
 * as a child process (`server/src/welcome/shot-refresh.ts`).
 *
 * Runs from the server's `build:welcome` script and the root `npm run build`.
 * See change: add-welcome-tutorial (tasks 3.1, 4.2, 5.4, 5.8).
 */
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { build } from "vite";

const here = path.dirname(fileURLToPath(import.meta.url));
const pkgRoot = path.resolve(here, "..");

/** Languages built; matches `HOME_MARKER_LANGS` (shared) and the i18n catalogs. */
export const WELCOME_LANGS = ["en", "hu", "zh-CN"];
export const DEFAULT_OUT_DIR = path.resolve(pkgRoot, "..", "server", "welcome");

/** The marker the server validates (`HomeMarker` on disk). */
export const WELCOME_MARKER = { v: 1, entry: "{lang}/index.html", fallback: "en", showPrompt: false };

function writeJson(file, value) {
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`);
}

async function buildLang(lang, tmpRoot) {
  const outDir = path.join(tmpRoot, lang);
  await build({
    root: pkgRoot,
    configFile: path.join(pkgRoot, "vite.config.ts"),
    logLevel: "warn",
    define: { __WELCOME_LANG__: JSON.stringify(lang) },
    build: { outDir, emptyOutDir: true },
  });
  return readFileSync(path.join(outDir, "index.html"), "utf8");
}

/**
 * Bundle `capture/run.ts` to one ES module (node built-ins and `playwright` stay external: the runner
 * resolves Playwright at run time, from wherever the user installed it).
 * @returns {Promise<{ code: string, shotManifestVersion: number }>}
 */
async function buildRunner(tmpRoot) {
  const outDir = path.join(tmpRoot, "capture");
  await build({
    root: pkgRoot,
    configFile: false,
    logLevel: "warn",
    build: {
      ssr: path.join(pkgRoot, "capture", "run.ts"),
      outDir,
      emptyOutDir: true,
      minify: false,
      target: "node22",
      rollupOptions: { output: { format: "es", entryFileNames: "run.mjs" } },
    },
  });
  const file = path.join(outDir, "run.mjs");
  const mod = await import(pathToFileURL(file).href);
  if (!Number.isInteger(mod.SHOT_MANIFEST_VERSION)) throw new Error("capture/run.mjs does not export an integer SHOT_MANIFEST_VERSION");
  return { code: readFileSync(file, "utf8"), shotManifestVersion: mod.SHOT_MANIFEST_VERSION };
}

/**
 * @param {{ outDir?: string, langs?: string[] }} [opts]
 * @returns {Promise<{ version: string, shotManifestVersion: number, outDir: string, langs: string[] }>}
 */
export async function buildWelcome(opts = {}) {
  const outDir = opts.outDir ?? DEFAULT_OUT_DIR;
  const langs = opts.langs ?? WELCOME_LANGS;
  const pkg = JSON.parse(readFileSync(path.join(pkgRoot, "package.json"), "utf8"));
  const tmpRoot = mkdtempSync(path.join(tmpdir(), "pi-welcome-build-"));
  try {
    const hash = createHash("sha256");
    hash.update(JSON.stringify(WELCOME_MARKER));
    for (const lang of langs) {
      const html = await buildLang(lang, tmpRoot);
      hash.update(`\u0000${lang}\u0000`).update(html);
      mkdirSync(path.join(outDir, lang), { recursive: true });
      writeFileSync(path.join(outDir, lang, "index.html"), html);
    }
    const runner = await buildRunner(tmpRoot);
    hash.update("\u0000capture/run.mjs\u0000").update(runner.code);
    mkdirSync(path.join(outDir, "capture"), { recursive: true });
    writeFileSync(path.join(outDir, "capture", "run.mjs"), runner.code);
    const version = `${pkg.version}+${hash.digest("hex").slice(0, 12)}`;
    writeJson(path.join(outDir, ".pi", "home.json"), WELCOME_MARKER);
    writeJson(path.join(outDir, "version.json"), { version, shotManifestVersion: runner.shotManifestVersion });
    return { version, shotManifestVersion: runner.shotManifestVersion, outDir, langs };
  } finally {
    rmSync(tmpRoot, { recursive: true, force: true });
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const r = await buildWelcome();
    // stderr: `npm pack --json` style consumers parse stdout.
    process.stderr.write(`[welcome] built ${r.langs.join(", ")} → ${path.relative(process.cwd(), r.outDir)} (${r.version})\n`);
  } catch (err) {
    console.error("[welcome] build failed:", err instanceof Error ? err.message : err);
    process.exit(1);
  }
}
