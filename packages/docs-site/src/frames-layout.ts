/**
 * Pure layout helpers for the Frame / Walk components: validate a capture
 * against the frame manifest and compute its per-capture scale ladder. Reads
 * nothing from disk (the manifest is passed in), so every failure that must
 * break the build is unit-testable.
 *
 * Dimensions come ONLY from the manifest. See change: add-public-docs-animated-tutorials (design D1).
 */

import { THEMES, type ViewportId } from "./docs-registry.js";
import type { FrameEntry, FrameManifest, ViewportEntry } from "./frames-manifest.js";

/** One recorded viewport of a capture, ready to render. */
export interface FrameView {
  name: string;
  viewport: ViewportId;
  /** CSS class carrying this capture's size + ladder rules. */
  cls: string;
  /** Recorded layout size: the iframe is laid out at exactly this size. */
  width: number;
  height: number;
  /** Size shown in the column at scale 1: the crop for cutouts, else the recorded size. */
  displayWidth: number;
  displayHeight: number;
  /** Translation applied to the iframe (crop origin); 0,0 for full views. */
  offset: { x: number; y: number };
  frames: FrameEntry[];
}

export interface WalkStepView {
  dark: string;
  light: string;
  caption: string;
  focus?: { x: number; y: number; w: number; h: number };
}

export interface WalkView {
  desktop: FrameView;
  /** Mobile still of the walk's target, when recorded. */
  mobile?: FrameView;
  /** Steps in order; the last is the outcome frame. */
  steps: WalkStepView[];
}

const VIEWPORT_ORDER: ViewportId[] = ["desktop", "mobile"];
const LADDER_MIN = 160;
const LADDER_STEP = 16;

const slug = (s: string) => s.replace(/[^a-zA-Z0-9]+/g, "-");

function toView(name: string, viewport: ViewportId, e: ViewportEntry, page: string): FrameView {
  const where = `of capture "${name}" on ${page}`;
  if (!(e.width > 0) || !(e.height > 0)) throw new Error(`Frame: ${viewport} viewport ${where} has no recorded size in the frame manifest`);
  if (!Array.isArray(e.frames) || e.frames.length === 0) throw new Error(`Frame: ${viewport} viewport ${where} has no frames`);
  e.frames.forEach((f, i) => {
    for (const theme of THEMES) {
      if (!f.files?.[theme]) throw new Error(`Frame: missing ${theme} frame for ${viewport} viewport ${where} (frame ${i + 1})`);
    }
  });
  const crop = e.crop;
  return {
    name,
    viewport,
    cls: `fr-${slug(name)}-${viewport}`,
    width: e.width,
    height: e.height,
    displayWidth: crop ? crop.w : e.width,
    displayHeight: crop ? crop.h : e.height,
    offset: crop ? { x: crop.x, y: crop.y } : { x: 0, y: 0 },
    frames: e.frames,
  };
}

/** Every recorded viewport of a capture, validated. Throws naming page and capture. */
export function resolveCapture(manifest: FrameManifest, name: string, page: string): FrameView[] {
  const target = manifest.targets[name];
  if (!target) throw new Error(`Frame: unknown capture "${name}" on ${page}`);
  const views = VIEWPORT_ORDER.filter((vp) => target[vp]).map((vp) => toView(name, vp, target[vp] as ViewportEntry, page));
  if (views.length === 0) throw new Error(`Frame: capture "${name}" on ${page} has no recorded viewport`);
  return views;
}

/** A walk: a desktop entry with step frames plus the outcome frame, all captioned. */
export function resolveWalk(manifest: FrameManifest, name: string, page: string): WalkView {
  const views = resolveCapture(manifest, name, page);
  const desktop = views.find((v) => v.viewport === "desktop");
  if (!desktop || desktop.frames.length < 2) throw new Error(`Walk: capture "${name}" on ${page} is not a walk (needs a desktop entry with a step and an outcome frame)`);
  desktop.frames.forEach((f, i) => {
    if (!f.caption) throw new Error(`Walk: frame ${i + 1} of capture "${name}" on ${page} has no caption`);
  });
  return {
    desktop,
    mobile: views.find((v) => v.viewport === "mobile"),
    steps: desktop.frames.map((f) => ({ dark: f.files.dark, light: f.files.light, caption: f.caption as string, focus: f.focus })),
  };
}

const num = (n: number) => String(Number(n.toFixed(5)));

/**
 * The capture's own CSS: size, `--s` scale ladder as `@container` rules keyed
 * to the container (column) width, and the iframe layout. Right without JS;
 * `public/frame-fit.js` refines `--s` to the exact wrapper width.
 */
export function frameCss(v: FrameView): string {
  const dw = v.displayWidth;
  const rungs: number[] = [];
  for (let w = LADDER_MIN; w < dw; w += LADDER_STEP) rungs.push(w);
  rungs.push(dw);
  const base = rungs[0] / dw;
  const translate = v.offset.x || v.offset.y ? ` translate(-${v.offset.x}px,-${v.offset.y}px)` : "";
  const out = [`.${v.cls}{max-width:${dw}px;aspect-ratio:${dw}/${v.displayHeight};--s:${num(base)}}`];
  for (const w of rungs) out.push(`@container (min-width:${w}px){.${v.cls}{--s:${num(w / dw)}}}`);
  out.push(`.${v.cls} .frame-ifr{width:${v.width}px;height:${v.height}px;transform:scale(var(--s))${translate}}`);
  return out.join("\n");
}
