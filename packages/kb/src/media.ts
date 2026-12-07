// Media ingestion (`kb embed --media <dir> --set <name>`) — change: add-omni-embedding-retrieval, design D7.
// TypeScript only decides WHAT to embed: it lists files, computes time windows from durations / SRT cues
// and PDF page counts, then sends path items to the sidecar (which decodes) and stores the returned
// vectors under unit "media". Durations come through the `MediaProbe` seam so tests need no ffmpeg.
// Logs carry counts and timings only — never transcript text or media bytes (spec: "Private media stays local").
import { execFile } from "node:child_process"; // ban:child_process-ok (kb package is self-contained; probes media duration with ffprobe)
import { createHash } from "node:crypto";
import { readdirSync, readFileSync, realpathSync, statSync } from "node:fs";
import { basename, dirname, extname, join, resolve, sep } from "node:path";
import { type EmbedItem, type EmbedModality, type Embedder, EmbedderError } from "./embedder.js";
import type { VectorKey, VectorRecord, VectorStore } from "./vector-store.js";

// --- windowing --------------------------------------------------------------------------------

const AUDIO_TARGET_S = 30;
const AUDIO_MIN_S = 20;
const AUDIO_MAX_S = 40;
const VIDEO_WINDOW_S = 16;
const VIDEO_FPS = 2;
const PDF_DPI = 150;

export interface TimeWindow {
  start: number;
  end: number;
}
export type SrtCue = TimeWindow;

const SRT_TIME = /(\d+):(\d{2}):(\d{2})[,.](\d{1,3})\s*-->\s*(\d+):(\d{2}):(\d{2})[,.](\d{1,3})/;
const secs = (h: string, m: string, s: string, ms: string) => Number(h) * 3600 + Number(m) * 60 + Number(s) + Number(ms.padEnd(3, "0")) / 1000;

/** Cue start/end seconds of an SRT file. Text is never kept: only the timing lines are read. */
export function parseSrt(text: string): SrtCue[] {
  const cues: SrtCue[] = [];
  for (const line of text.replace(/^\uFEFF/, "").split(/\r?\n/)) {
    const m = SRT_TIME.exec(line);
    if (m) cues.push({ start: secs(m[1], m[2], m[3], m[4]), end: secs(m[5], m[6], m[7], m[8]) });
  }
  return cues;
}

const round3 = (n: number) => Math.round(n * 1000) / 1000;

function fixedWindows(durationS: number, step: number): TimeWindow[] {
  const out: TimeWindow[] = [];
  for (let s = 0; s < durationS; s += step) out.push({ start: round3(s), end: round3(Math.min(s + step, durationS)) });
  return out;
}

/** Audio windows. With SRT cues: boundaries sit on cue ends, each window within [20,40] s (target 30 s)
 *  and never leaving a tail under 20 s; where no cue boundary fits the window is cut at the target.
 *  Without cues: fixed 30 s windows (the last one may be shorter). */
export function segmentAudio(durationS: number, cues: SrtCue[] = []): TimeWindow[] {
  if (!(durationS > 0)) return [];
  if (!cues.length) return fixedWindows(durationS, AUDIO_TARGET_S);
  const bounds = [...new Set([...cues.map((c) => round3(c.end)).filter((e) => e > 0 && e < durationS), round3(durationS)])].sort((a, b) => a - b);
  const out: TimeWindow[] = [];
  let start = 0;
  while (start < durationS) {
    const remaining = durationS - start;
    let end: number;
    const fits = bounds.filter((b) => b - start >= AUDIO_MIN_S && b - start <= AUDIO_MAX_S && (durationS - b === 0 || durationS - b >= AUDIO_MIN_S));
    if (fits.length) end = fits.reduce((best, b) => (Math.abs(b - start - AUDIO_TARGET_S) < Math.abs(best - start - AUDIO_TARGET_S) ? b : best));
    else if (remaining <= AUDIO_MAX_S) end = durationS;
    else end = round3(start + Math.min(AUDIO_TARGET_S, remaining - AUDIO_MIN_S));
    out.push({ start: round3(start), end });
    start = end;
  }
  return out;
}

/** Video clips: consecutive 16 s windows (frames are sampled at `VIDEO_FPS` by the sidecar). */
export function segmentVideo(durationS: number): TimeWindow[] {
  return durationS > 0 ? fixedWindows(durationS, VIDEO_WINDOW_S) : [];
}

// --- probing (seam) ---------------------------------------------------------------------------

/** Metadata the segmenter needs; the default implementation shells out to `ffprobe` / reads the PDF. */
export interface MediaProbe {
  duration(path: string, modality: "audio" | "video"): Promise<number>;
  pdfPages(path: string): Promise<number>;
}

export class MediaToolMissingError extends Error {
  readonly tool: string;
  constructor(tool: string) {
    super(`${tool} not found — run \`pi-omni-embed doctor\``);
    this.name = "MediaToolMissingError";
    this.tool = tool;
  }
}
class MediaProbeError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "MediaProbeError";
  }
}
/** The target directory is not under `omni.mediaRoots`. */
export class MediaRootError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "MediaRootError";
  }
}

function defaultProbe(): MediaProbe {
  return {
    duration: (path) =>
      new Promise((res, rej) => {
        execFile("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "default=nw=1:nk=1", path], { timeout: 60_000 }, (err, stdout) => {
          if (err && (err as NodeJS.ErrnoException).code === "ENOENT") return rej(new MediaToolMissingError("ffprobe"));
          const n = Number(String(stdout).trim());
          if (err || !Number.isFinite(n)) return rej(new MediaProbeError("ffprobe could not read a duration"));
          res(n);
        });
      }),
    pdfPages: async (path) => {
      // No PDF library in this package: read the page tree's /Count (works for classic xref files;
      // PDFs that hide the tree in compressed object streams fail with a clear message).
      const raw = readFileSync(path).toString("latin1");
      const counts = [...raw.matchAll(/\/Type\s*\/Pages\b[^>]*?\/Count\s+(\d+)|\/Count\s+(\d+)[^>]*?\/Type\s*\/Pages\b/g)].map((m) => Number(m[1] ?? m[2]));
      const n = counts.length ? Math.max(...counts) : (raw.match(/\/Type\s*\/Page\b/g) ?? []).length;
      if (!n) throw new MediaProbeError("cannot determine the PDF page count");
      return n;
    },
  };
}

// --- file kinds -------------------------------------------------------------------------------

const KINDS: Record<string, EmbedModality> = {
  ".png": "image", ".jpg": "image", ".jpeg": "image", ".webp": "image", ".gif": "image", ".bmp": "image",
  ".pdf": "pdf-page",
  ".mp3": "audio", ".wav": "audio", ".m4a": "audio", ".flac": "audio", ".ogg": "audio", ".opus": "audio", ".aac": "audio",
  ".mp4": "video", ".mov": "video", ".mkv": "video", ".webm": "video", ".m4v": "video",
};
/** Modality of a media file by extension, or null when it is not media this command handles. */
export function mediaModality(path: string): EmbedModality | null {
  return KINDS[extname(path).toLowerCase()] ?? null;
}
/** The validation flag a modality needs (a PDF page is encoded as an image — sidecar rule). */
const needs = (m: EmbedModality): string => (m === "pdf-page" ? "image" : m);

function listMedia(dir: string): Array<{ path: string; modality: EmbedModality }> {
  const out: Array<{ path: string; modality: EmbedModality }> = [];
  const walk = (d: string) => {
    for (const e of readdirSync(d, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1))) {
      if (e.name.startsWith(".")) continue;
      const p = join(d, e.name);
      if (e.isDirectory()) walk(p);
      else if (e.isFile()) {
        const modality = mediaModality(p);
        if (modality) out.push({ path: p, modality });
      }
    }
  };
  walk(dir);
  return out;
}

const sha = (s: string) => createHash("sha256").update(s).digest("hex");
const SEGMENTATION = "seg1"; // bump when window rules change → every file re-embeds
const stat = (p: string): string => {
  try {
    const s = statSync(p);
    return `${s.size}:${Math.floor(s.mtimeMs)}`;
  } catch {
    return "-";
  }
};
const srtSibling = (path: string) => join(dirname(path), `${basename(path, extname(path))}.srt`);
/** Change fingerprint of a file: size + mtime of it and of its SRT (cheap — media files are big). */
const fingerprint = (path: string, modality: EmbedModality) => sha(`${SEGMENTATION}|${modality}|${stat(path)}|${modality === "audio" ? stat(srtSibling(path)) : ""}`);

// --- ingestion --------------------------------------------------------------------------------

interface Planned {
  items: EmbedItem[];
  recs: Array<Omit<VectorRecord, "vec" | "model">>;
}

async function plan(path: string, modality: EmbedModality, set: string, hash: string, probe: MediaProbe): Promise<Planned> {
  const base = basename(path);
  const rec = (unitId: string, label: string, extra: Partial<VectorRecord> = {}) => ({ unit: "media" as const, root: set, path, unitId, modality, mediaSet: set, label, contentHash: hash, ...extra });
  if (modality === "image") return { items: [{ path, modality }], recs: [rec("img", base)] };
  if (modality === "pdf-page") {
    const pages = await probe.pdfPages(path);
    const nums = Array.from({ length: pages }, (_, i) => i + 1);
    return { items: nums.map((page) => ({ path, modality, page, dpi: PDF_DPI })), recs: nums.map((n) => rec(`p:${n}`, `${base} p.${n}`)) };
  }
  const duration = await probe.duration(path, modality);
  let windows: TimeWindow[];
  if (modality === "video") windows = segmentVideo(duration);
  else {
    let cues: SrtCue[] = [];
    try {
      cues = parseSrt(readFileSync(srtSibling(path), "utf8"));
    } catch { /* no sibling SRT: fixed windows */ }
    windows = segmentAudio(duration, cues);
  }
  if (!windows.length) throw new MediaProbeError("media has no duration");
  return {
    items: windows.map((window) => (modality === "video" ? { path, modality, window, fps: VIDEO_FPS } : { path, modality, window })),
    recs: windows.map((w) => rec(`w:${w.start}-${w.end}`, base, { startS: w.start, endS: w.end })),
  };
}

export interface MediaReport {
  set: string;
  model: string;
  files: { embedded: number; unchanged: number; skippedUnvalidated: number; failed: number };
  items: { embedded: number; removed: number };
  skipped: Array<{ path: string; modality: EmbedModality; reason: "skipped-unvalidated" }>;
  failures: Array<{ path: string; error: string }>;
  ms: number;
}

interface EmbedMediaFilesOpts {
  set: string;
  probe?: MediaProbe;
  /** Items per embed call (default 8). */
  batchSize?: number;
  /** Receives content-free progress/summary lines. */
  log?: (line: string) => void;
  /** Also delete the set's vectors of files under this directory that are no longer in `files`. */
  removeMissingUnder?: string;
}

const realpath = (p: string) => {
  try {
    return realpathSync.native(p);
  } catch {
    return resolve(p);
  }
};
const under = (child: string, root: string) => child === root || child.startsWith(root.endsWith(sep) ? root : root + sep);

const doctorHint = (msg: string) => (/ffmpeg|ffprobe/i.test(msg) && !msg.includes("pi-omni-embed doctor") ? `${msg} — run \`pi-omni-embed doctor\`` : msg);

/** Embed the given media files into `set` (unchanged files are skipped by fingerprint). Vectors of a
 *  file are replaced atomically; a failing file is reported and the rest continue, except when the
 *  embedding service itself is unreachable. */
export async function embedMediaFiles(vec: VectorStore, embedder: Embedder, files: Array<{ path: string; modality: EmbedModality }>, opts: EmbedMediaFilesOpts): Promise<MediaReport> {
  const t0 = performance.now();
  const { set } = opts;
  const model = embedder.model;
  const probe = opts.probe ?? defaultProbe();
  const log = opts.log ?? (() => {});
  const batch = Math.max(1, Math.trunc(opts.batchSize ?? 8));
  const rep: MediaReport = { set, model, files: { embedded: 0, unchanged: 0, skippedUnvalidated: 0, failed: 0 }, items: { embedded: 0, removed: 0 }, skipped: [], failures: [], ms: 0 };

  const existing = new Map<string, { keys: VectorKey[]; hashes: Set<string> }>();
  for (const m of vec.list(model, "media")) {
    if (m.root !== set) continue;
    const g = existing.get(m.path) ?? { keys: [], hashes: new Set<string>() };
    g.keys.push(m);
    g.hashes.add(m.contentHash);
    existing.set(m.path, g);
  }
  if (opts.removeMissingUnder) {
    const present = new Set(files.map((f) => f.path));
    const gone = [...existing].filter(([p]) => under(p, opts.removeMissingUnder!) && !present.has(p));
    vec.remove(gone.flatMap(([, g]) => g.keys));
    rep.items.removed += gone.reduce((n, [, g]) => n + g.keys.length, 0);
    for (const [p] of gone) existing.delete(p);
  }

  const todo: Array<{ path: string; modality: EmbedModality; hash: string }> = [];
  for (const f of files) {
    const hash = fingerprint(f.path, f.modality);
    const prev = existing.get(f.path);
    if (prev && prev.hashes.size === 1 && prev.hashes.has(hash)) rep.files.unchanged++;
    else todo.push({ ...f, hash });
  }

  if (todo.length) {
    let validated: Record<string, boolean>;
    try {
      validated = (await embedder.health()).validated;
    } catch (e) {
      throw new Error(`embedding service unavailable: ${(e as Error).message}`, { cause: e });
    }
    for (const f of todo) {
      if (validated[needs(f.modality)] !== true) {
        rep.skipped.push({ path: f.path, modality: f.modality, reason: "skipped-unvalidated" });
        rep.files.skippedUnvalidated++;
        log(`skipped-unvalidated ${f.modality} ${f.path}`);
        continue;
      }
      try {
        const p = await plan(f.path, f.modality, set, f.hash, probe);
        const vectors: Float32Array[] = [];
        for (let i = 0; i < p.items.length; i += batch) {
          const res = await embedder.embed({ kind: "document", items: p.items.slice(i, i + batch) });
          if (res.model !== model) throw new Error(`embedder answered with model ${res.model}, expected ${model}`);
          if (res.vectors.length !== Math.min(batch, p.items.length - i)) throw new Error("embedder returned a wrong number of vectors");
          vectors.push(...res.vectors);
        }
        const stale = existing.get(f.path)?.keys ?? [];
        vec.remove(stale);
        rep.items.removed += stale.length;
        vec.upsert(p.recs.map((r, i) => ({ ...r, model, vec: vectors[i] })));
        rep.files.embedded++;
        rep.items.embedded += p.recs.length;
      } catch (e) {
        if (e instanceof EmbedderError && e.kind === "unreachable") throw e;
        const error = doctorHint(e instanceof MediaToolMissingError ? e.message : (e as Error).message);
        rep.failures.push({ path: f.path, error });
        rep.files.failed++;
        log(`failed ${f.modality} ${f.path}: ${error}`);
      }
    }
  }
  rep.ms = Math.round(performance.now() - t0);
  const { embedded, unchanged, skippedUnvalidated, failed } = rep.files;
  log(`media set ${set} (${model}): ${embedded} embedded, ${unchanged} unchanged, ${skippedUnvalidated} skipped-unvalidated, ${failed} failed; ${rep.items.embedded} items added, ${rep.items.removed} removed in ${rep.ms}ms`);
  return rep;
}

export interface EmbedMediaOpts extends EmbedMediaFilesOpts {
  dir: string;
  /** Absolute `omni.mediaRoots`; `dir` must resolve (symlinks followed) under one of them. */
  mediaRoots: string[];
}

/** `kb embed --media <dir> --set <name>`: scan `dir`, refresh the set, drop vectors of files that vanished. */
export async function embedMedia(vec: VectorStore, embedder: Embedder, opts: EmbedMediaOpts): Promise<MediaReport> {
  const dir = resolve(opts.dir);
  const real = realpath(dir);
  if (!opts.mediaRoots.some((r) => under(real, realpath(r)))) {
    throw new MediaRootError(`${dir} is not under any configured media root — add its directory to omni.mediaRoots (.pi/dashboard/knowledge_base.json)`);
  }
  return embedMediaFiles(vec, embedder, listMedia(dir), { ...opts, removeMissingUnder: dir });
}
