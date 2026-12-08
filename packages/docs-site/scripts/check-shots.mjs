#!/usr/bin/env node
/**
 * Shot check — filesystem only, no browser (design.md Decision 4 "Size").
 *
 *   node scripts/check-shots.mjs [--dir public/screenshots] [--manifest src/shots-manifest.json] [--allow-pointers]
 *
 * For every manifest entry: the file exists, starts with the PNG signature (an
 * un-hydrated Git LFS pointer fails), matches its sha256 and is within the
 * per-image budget. The tree stays within the total budget and holds no PNG the
 * manifest does not list. Runs on the staged tree before promotion and in
 * deploy-site.yml before the Pages upload.
 *
 * `--allow-pointers` (unit-test lane without LFS hydration) skips the content
 * checks for files that are LFS pointers, keeping presence + listing checks.
 *
 * See change: add-end-user-docs.
 */

import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));

/**
 * Budgets from the pilot capture (task 6.6; caps 1 MB / 120 MB): 52 images,
 * max 602 KB, p95 380 KB, median 202 KB, 12 MB total. Per image ≈ 1.5 × max;
 * total leaves room for the registry to grow ~5×.
 */
export const PER_IMAGE_BUDGET = 900 * 1024;
export const TOTAL_BUDGET = 60 * 1024 * 1024;

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const LFS_POINTER = /^version https:\/\/git-lfs\.github\.com\/spec\//;

export const isLfsPointer = (buf) => buf.length < 1024 && LFS_POINTER.test(buf.toString("utf8"));

function listPngs(dir, out = []) {
  if (!existsSync(dir)) return out;
  for (const e of readdirSync(dir)) {
    const p = join(dir, e);
    if (statSync(p).isDirectory()) listPngs(p, out);
    else if (p.endsWith(".png")) out.push(p);
  }
  return out;
}

/**
 * @param {{ dir: string, manifest: { images: Record<string, { sha256: string }> }, perImage?: number, total?: number, allowPointers?: boolean }} a
 * @returns {string[]} violations
 */
/** Content checks for one listed image; returns its byte size when it counts toward the total. */
function checkEntry(dir, rel, meta, perImage, allowPointers, errors) {
  const file = join(dir, rel);
  if (!existsSync(file)) { errors.push(`${rel}: listed in the shot manifest but missing`); return 0; }
  const buf = readFileSync(file);
  if (isLfsPointer(buf)) {
    if (!allowPointers) errors.push(`${rel}: is a Git LFS pointer, not an image (LFS not hydrated)`);
    return 0;
  }
  if (!buf.subarray(0, 8).equals(PNG_SIGNATURE)) { errors.push(`${rel}: not a PNG (bad signature)`); return 0; }
  const sha = createHash("sha256").update(buf).digest("hex");
  if (sha !== meta.sha256) errors.push(`${rel}: sha256 ${sha} differs from the shot manifest`);
  if (buf.length > perImage) errors.push(`${rel}: ${buf.length} bytes exceeds the per-image budget of ${perImage}`);
  return buf.length;
}

/**
 * @param {{ dir: string, manifest: { images: Record<string, { sha256: string }> }, perImage?: number, total?: number, allowPointers?: boolean }} a
 * @returns {string[]} violations
 */
export function checkShots({ dir, manifest, perImage = PER_IMAGE_BUDGET, total = TOTAL_BUDGET, allowPointers = false }) {
  const errors = [];
  let sum = 0;
  for (const [rel, meta] of Object.entries(manifest.images)) sum += checkEntry(dir, rel, meta, perImage, allowPointers, errors);
  if (sum > total) errors.push(`screenshot tree: ${sum} bytes exceeds the total budget of ${total}`);
  const listed = new Set(Object.keys(manifest.images));
  for (const file of listPngs(dir)) {
    const rel = relative(dir, file).replace(/\\/g, "/");
    if (!listed.has(rel)) errors.push(`${rel}: PNG not listed in the shot manifest`);
  }
  return errors;
}

export function main(argv = process.argv.slice(2)) {
  const arg = (name, fallback) => {
    const i = argv.indexOf(`--${name}`);
    return i >= 0 ? argv[i + 1] : fallback;
  };
  const dir = arg("dir", join(HERE, "..", "public", "screenshots"));
  const manifest = JSON.parse(readFileSync(arg("manifest", join(HERE, "..", "src", "shots-manifest.json")), "utf8"));
  const errors = checkShots({ dir, manifest, allowPointers: argv.includes("--allow-pointers") });
  if (errors.length) {
    console.error(`check-shots: ${errors.length} violation(s):\n  ${errors.join("\n  ")}`);
    return 1;
  }
  console.log(`check-shots: ${Object.keys(manifest.images).length} images OK`);
  return 0;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) process.exit(main());
