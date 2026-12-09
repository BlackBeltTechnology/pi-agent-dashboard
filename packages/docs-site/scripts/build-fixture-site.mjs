#!/usr/bin/env node
/**
 * Builds a SCRATCH copy of the docs package with fixture frame content, for the
 * docs-site Playwright lane (frames.spec.ts, walk-player.spec.ts). The real
 * `src/content` tree is never touched: fixture pages and frames live under
 * tests/e2e/docs-site/fixtures/ and are overlaid onto the copy only.
 *
 *   node packages/docs-site/scripts/build-fixture-site.mjs   -> packages/docs-site/.fixture-site/dist
 *
 * Pipeline matches the package `build` script: astro build (Starlight runs
 * Pagefind inside it) -> copy-frames -> csp.mjs. The copy lives under the package
 * so bare imports resolve through its node_modules (same trick as build-output.test.ts).
 * Serve it with `DOCS_DIST=<scratch>/dist node scripts/serve-dist.mjs <port>`.
 *
 * See change: add-public-docs-animated-tutorials (tasks 4.4, 5.3).
 */

import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const PKG = resolve(HERE, "..");
const FIXTURES = resolve(PKG, "..", "..", "tests", "e2e", "docs-site", "fixtures");
export const SCRATCH = join(PKG, ".fixture-site");
export const FIXTURE_DIST = join(SCRATCH, "dist");

function run(args, cwd, env) {
  const r = spawnSync(process.execPath, args, { cwd, env, encoding: "utf8" });
  if (r.status !== 0) {
    console.error(`${r.stdout}\n${r.stderr}`);
    throw new Error(`fixture site build failed: node ${args.map((a) => a.replace(PKG, "<pkg>")).join(" ")}`);
  }
}

export function buildFixtureSite() {
  rmSync(SCRATCH, { recursive: true, force: true });
  mkdirSync(SCRATCH, { recursive: true });
  for (const entry of ["astro.config.ts", "package.json", "src", "public"]) cpSync(join(PKG, entry), join(SCRATCH, entry), { recursive: true });
  cpSync(join(FIXTURES, "pages"), join(SCRATCH, "src", "content", "docs", "frames-fixture"), { recursive: true });
  // The real pages (copied above) use the real recorded targets: an unknown capture fails the build and
  // `csp.mjs` resolves every frame ref, so start from the real frames and overlay the fixture ones.
  const realFrames = join(PKG, "frames");
  const realManifest = join(realFrames, "manifest.json");
  const real = existsSync(realManifest) ? JSON.parse(readFileSync(realManifest, "utf8")) : { files: {}, targets: {} };
  if (existsSync(realFrames)) cpSync(realFrames, join(SCRATCH, "frames"), { recursive: true });
  cpSync(join(FIXTURES, "frames"), join(SCRATCH, "frames"), { recursive: true });
  const fixturePath = join(SCRATCH, "frames", "manifest.json");
  const fixture = JSON.parse(readFileSync(fixturePath, "utf8"));
  writeFileSync(fixturePath, `${JSON.stringify({ files: { ...real.files, ...fixture.files }, targets: { ...real.targets, ...fixture.targets } }, null, 2)}\n`);

  const astroBin = join(dirname(createRequire(join(PKG, "package.json")).resolve("astro/package.json")), "bin", "astro.mjs");
  // Build exactly like the deploy: production env, no vitest/Vite leakage into `base`.
  const env = { ...process.env, NODE_ENV: "production" };
  for (const k of ["BASE_URL", "MODE", "DEV", "PROD", "SSR"]) delete env[k];
  run([astroBin, "build", "--root", SCRATCH, "--outDir", FIXTURE_DIST], SCRATCH, env);
  run([join(HERE, "copy-frames.mjs"), FIXTURE_DIST, join(SCRATCH, "frames")], SCRATCH, env);
  run([join(HERE, "csp.mjs"), FIXTURE_DIST], SCRATCH, env);
  console.log(`fixture docs site built: ${FIXTURE_DIST}`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) buildFixtureSite();
