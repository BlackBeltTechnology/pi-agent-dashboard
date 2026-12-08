/**
 * Build-time loader of `frames/manifest.json` for the Frame / Walk components.
 *
 * Reads ONLY the manifest (never a frame file): the build must succeed when the
 * frames are Git LFS pointer text, and every dimension comes from the manifest.
 * `frames/` sits next to `src/`, outside `public/`; it is resolved from the
 * build's working directory (the package root for `astro build`, the scratch
 * root for the test/fixture builds), `DOCS_FRAMES_DIR` overrides.
 *
 * A package with no `frames/manifest.json` yet yields EMPTY_MANIFEST, so the
 * default tree builds until frames are recorded; the first capture lookup then
 * fails naming page and capture. A manifest that is not JSON (an unhydrated LFS
 * pointer) throws a clear error, but only when a component asks for it.
 *
 * See change: add-public-docs-animated-tutorials (design D1).
 */

import { existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { EMPTY_MANIFEST, type FrameManifest } from "./frames-manifest.js";

export function framesDir(): string {
  return resolve(process.env.DOCS_FRAMES_DIR ?? join(process.cwd(), "frames"));
}

export function loadFramesManifest(dir: string = framesDir()): FrameManifest {
  const path = join(dir, "manifest.json");
  if (!existsSync(path)) return EMPTY_MANIFEST;
  const text = readFileSync(path, "utf8");
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error(`frames manifest ${path} is not valid JSON (an unhydrated Git LFS pointer? run \`git lfs pull\`)`);
  }
  const m = parsed as Partial<FrameManifest>;
  if (!m || typeof m !== "object" || typeof m.targets !== "object" || m.targets === null) {
    throw new Error(`frames manifest ${path} has no "targets" object`);
  }
  return { files: m.files ?? {}, targets: m.targets };
}
