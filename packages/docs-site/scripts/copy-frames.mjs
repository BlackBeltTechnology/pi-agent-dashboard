#!/usr/bin/env node
/**
 * Build step between `astro build` and `csp.mjs`: copy the recorded frames into
 * the built site.
 *
 *   node scripts/copy-frames.mjs [dist] [frames]
 *
 * `frames/` lives OUTSIDE `public/` (Astro, Pagefind and csp.mjs must never see
 * the frame files — an unhydrated checkout holds LFS pointer text), so the
 * build copies it verbatim to `dist/frames/` after Astro and Pagefind ran.
 * Files are copied as bytes and never read as text. A package without a
 * `frames/` directory (no frames recorded yet) is a no-op.
 *
 * See change: add-public-docs-animated-tutorials (design D1).
 */

import { cpSync, existsSync, rmSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));

/** Copy `framesDir` to `<distDir>/frames`. Returns false when there is nothing to copy. */
export function copyFrames(distDir, framesDir) {
  if (!existsSync(framesDir) || !statSync(framesDir).isDirectory()) return false;
  const target = join(distDir, "frames");
  rmSync(target, { recursive: true, force: true });
  cpSync(framesDir, target, { recursive: true });
  return true;
}

export function main(argv = process.argv.slice(2)) {
  const dist = resolve(argv[0] ?? join(HERE, "..", "dist"));
  const frames = resolve(argv[1] ?? join(HERE, "..", "frames"));
  if (!existsSync(dist)) {
    console.error(`copy-frames: dist ${dist} does not exist (run astro build first)`);
    return 1;
  }
  console.log(copyFrames(dist, frames) ? `copy-frames: ${frames} -> ${join(dist, "frames")}` : `copy-frames: no ${frames}, nothing to copy`);
  return 0;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) process.exit(main());
