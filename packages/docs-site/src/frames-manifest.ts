/**
 * Frame manifest contract — shared by the recorder (capture/), `check-frames`,
 * the Astro frame/walk components and the player. Pure types + tiny helpers.
 *
 * Layout under `packages/docs-site/frames/` (Git LFS):
 *   manifest.json
 *   <target>/<viewport>-<theme>-<n>.html   one recorded frame (n is 1-based; a still has n = 1)
 *   css/<sha>.css                          content-addressed stylesheets (incl. css/fonts.<sha>.css)
 *   assets/<sha>.<ext>                     content-addressed images / fonts
 *
 * See change: add-public-docs-animated-tutorials (design D1, D2).
 */

import type { ThemeId, ViewportId } from "./docs-registry.js";

/** CSS-pixel rectangle in the frame's own coordinate space (recorded layout width). */
export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface FrameEntry {
  /** Paths relative to `frames/`, one per theme (same application state). */
  files: Record<ThemeId, string>;
  /** Walk step caption or the outcome caption; absent on a still. */
  caption?: string;
  /** Box of the step target, for pointer + ring placement. */
  focus?: Box;
}

export interface ViewportEntry {
  /** Recorded layout size; the iframe is laid out at exactly this size. */
  width: number;
  height: number;
  /** Cutout region of a component/dialog target; absent for a full view. */
  crop?: Box;
  frames: FrameEntry[];
}

export interface FrameManifest {
  /** sha256 (hex) of every frame, stylesheet and asset, keyed by path relative to `frames/`. */
  files: Record<string, string>;
  targets: Record<string, Partial<Record<ViewportId, ViewportEntry>>>;
}

export const EMPTY_MANIFEST: FrameManifest = { files: {}, targets: {} };

/** Relative path of one recorded frame. */
export function framePath(target: string, viewport: ViewportId, theme: ThemeId, n: number): string {
  return `${target}/${viewport}-${theme}-${n}.html`;
}

/** Deterministic manifest: keys sorted so two identical runs produce identical bytes. */
export function sortFrameManifest(m: FrameManifest): FrameManifest {
  const sortObj = <T>(o: Record<string, T>): Record<string, T> =>
    Object.fromEntries(Object.entries(o).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));
  return {
    files: sortObj(m.files),
    targets: Object.fromEntries(
      Object.entries(sortObj(m.targets)).map(([name, vps]) => [name, sortObj(vps as Record<string, ViewportEntry>)]),
    ) as FrameManifest["targets"],
  };
}
