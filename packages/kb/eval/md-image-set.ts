// md→image eval set (change: add-omni-embedding-retrieval, design D8): the repo's own markdown says what
// its images show (`![alt](path)`), so alt text is a free, NOT click-mined query and the image path its
// expected hit. The images are embedded into the media set `eval-repo` through the EVAL sidecar instance
// (own state dir, allowlist `omni.mediaRoots ∪ {repoRoot}`, design D3) — the user's instance is never
// restarted or widened, and `omni.mediaRoots` may stay empty.
//
//   const embedder = evalEmbedder(cfg, repoRoot);
//   const set = await buildMdImageSet({ repoRoot, vec, embedder });
//   const metrics = await scoreMdImageSet({ vec, embedder, golden: set.golden });
import { existsSync, readdirSync, readFileSync, realpathSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve, sep } from "node:path";
import { type Embedder, type HttpEmbedderOpts, HttpEmbedder, mediaRootsFromConfig } from "../src/embedder.js";
import { embedMediaFiles, mediaModality, type MediaProbe, type MediaReport } from "../src/media.js";
import type { VectorStore } from "../src/vector-store.js";

/** Eval media set the repo's referenced images are embedded into. */
export const EVAL_REPO_SET = "eval-repo";
/** State dir of the eval sidecar instance (kept apart from the user's `~/.pi/omni-embed/run/`). */
export const EVAL_STATE_DIR = join(homedir(), ".pi", "omni-embed", "eval-run");

export interface ImageRef {
  alt: string;
  /** Absolute path of the referenced image. */
  path: string;
  /** Repo-relative markdown file that references it. */
  mdFile: string;
}
export interface MdImageGoldenItem {
  q: string;
  /** Absolute image path. */
  expect: string;
}

const IMG_REF = /!\[([^\]]*)\]\(\s*<?([^)\s>]+)>?(?:\s+(?:"[^"]*"|'[^']*'))?\s*\)/g;
const SKIP_DIRS = new Set(["node_modules", "dist", "build", "coverage"]);
const MIN_ALT = 3;

function* markdownFiles(dir: string): Generator<string> {
  for (const e of readdirSync(dir, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1))) {
    if (e.name.startsWith(".") || SKIP_DIRS.has(e.name)) continue;
    const p = join(dir, e.name);
    if (e.isDirectory()) yield* markdownFiles(p);
    else if (e.isFile() && e.name.toLowerCase().endsWith(".md")) yield p;
  }
}

const real = (p: string) => {
  try {
    return realpathSync.native(p);
  } catch {
    return p;
  }
};

/** Images referenced from the repo's markdown: local, existing, inside the repo, embeddable (not SVG),
 *  with a meaningful alt text. One entry per distinct (alt, image). */
export function collectImageRefs(repoRoot: string): ImageRef[] {
  const root = resolve(repoRoot);
  const realRoot = real(root);
  const seen = new Set<string>();
  const out: ImageRef[] = [];
  for (const md of markdownFiles(root)) {
    const text = readFileSync(md, "utf8");
    for (const m of text.matchAll(IMG_REF)) {
      const alt = m[1].trim();
      const target = m[2].split(/[#?]/)[0];
      if (alt.length < MIN_ALT || !target || /^[a-z][a-z0-9+.-]*:/i.test(target)) continue; // empty alt / remote / data: URI
      let decoded = target;
      try { decoded = decodeURIComponent(target); } catch { /* keep the raw target */ }
      const abs = decoded.startsWith("/") ? join(root, decoded) : resolve(dirname(md), decoded);
      if (mediaModality(abs) !== "image" || !existsSync(abs)) continue;
      const r = real(abs);
      if (r !== realRoot && !r.startsWith(realRoot + sep)) continue; // never reach outside the repo
      const key = `${alt}\u0000${abs}`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({ alt, path: abs, mdFile: md.slice(root.length + 1) });
    }
  }
  return out;
}

/** HttpEmbedder bound to the EVAL instance: allowlist `omni.mediaRoots ∪ {repoRoot}`, its own state dir. */
export function evalEmbedder(
  cfg: { cwd?: string; omni: { model: string; mediaRoots: string[]; sidecarCommand: string; idleMinutes: number } },
  repoRoot: string,
  over: Partial<HttpEmbedderOpts> = {},
): HttpEmbedder {
  return new HttpEmbedder({
    model: cfg.omni.model,
    allowlist: [...mediaRootsFromConfig(cfg), resolve(repoRoot)],
    stateDir: EVAL_STATE_DIR,
    sidecarCommand: cfg.omni.sidecarCommand,
    idleMinutes: cfg.omni.idleMinutes,
    ...over,
  });
}

export interface MdImageSet {
  set: string;
  /** Alt-text queries whose image is in the vector plane (images skipped as unvalidated / failed are absent). */
  golden: MdImageGoldenItem[];
  report: MediaReport;
}

/** Embed the repo's referenced images into `eval-repo` (unchanged images are skipped) and derive the golden items. */
export async function buildMdImageSet(opts: { repoRoot: string; vec: VectorStore; embedder: Embedder; set?: string; probe?: MediaProbe; log?: (line: string) => void }): Promise<MdImageSet> {
  const set = opts.set ?? EVAL_REPO_SET;
  const refs = collectImageRefs(opts.repoRoot);
  const images = [...new Set(refs.map((r) => r.path))];
  const report = await embedMediaFiles(opts.vec, opts.embedder, images.map((path) => ({ path, modality: "image" as const })), { set, probe: opts.probe, log: opts.log });
  const embedded = new Set(opts.vec.list(opts.embedder.model, "media").filter((m) => m.root === set).map((m) => m.path));
  return { set, golden: refs.filter((r) => embedded.has(r.path)).map((r) => ({ q: r.alt, expect: r.path })), report };
}

export interface MdImageMetrics {
  n: number;
  "P@1": number;
  "Recall@K": number;
  MRR: number;
}

/** Media matcher: rank of the expected image among the set's images for each alt-text query. */
export async function scoreMdImageSet(opts: { vec: VectorStore; embedder: Embedder; golden: MdImageGoldenItem[]; set?: string; k?: number }): Promise<MdImageMetrics> {
  const set = opts.set ?? EVAL_REPO_SET;
  const k = opts.k ?? 10;
  let p1 = 0, recall = 0, rr = 0;
  for (const g of opts.golden) {
    const { vectors } = await opts.embedder.embed({ kind: "query", items: [{ text: g.q }] });
    const hits = opts.vec.knn(opts.embedder.model, "media", vectors[0], k, { mediaSet: set, modality: "image" });
    const i = hits.findIndex((h) => h.path === g.expect);
    if (i === 0) p1++;
    if (i >= 0) { recall++; rr += 1 / (i + 1); }
  }
  const n = opts.golden.length;
  return { n, "P@1": n ? p1 / n : 0, "Recall@K": n ? recall / n : 0, MRR: n ? rr / n : 0 };
}
