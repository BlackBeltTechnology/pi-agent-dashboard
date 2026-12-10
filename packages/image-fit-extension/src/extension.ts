/**
 * pi-image-fit extension entry point.
 *
 * Registers a single `tool_call` hook that, when the agent reads an
 * image whose byte size or long edge exceeds the configured limits,
 * re-encodes the image to a smaller temp file and rewrites
 * `event.input.path` so the built-in Read attaches the resized bytes.
 *
 * All work is wrapped in try/catch with fall-through: any failure
 * leaves `event.input.path` unmodified and logs a single warning.
 *
 * Spec: pi-image-fit/spec.md (all requirements).
 * Design: design.md.
 */

import * as fs from "node:fs/promises";
import * as path from "node:path";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import {
  type CacheScope,
  ContentCache,
  cacheKey,
  cleanupOrphans,
  cleanupSession,
  ensureDir,
  hasCached,
  scopeFor,
} from "./cache.js";
import * as log from "./log.js";
import { type ImageFitConfig, readConfigFromEnv } from "./policy.js";
// Namespace import so tests can `vi.spyOn(resize, "resizeBuffer")` on the
// `context`-seam path (ESM named imports are read-only live bindings).
import * as resize from "./resize.js";
import {
  isImagePath,
  needsResize,
  outputFormatFor,
  probeDims,
  resizeToFile,
} from "./resize.js";

export default function imageFitExtension(pi: ExtensionAPI): void {
  // No ctx exists yet: hold load-time diagnostics (config warnings, the
  // disabled notice) until session_start, so they reach pi's UI instead of
  // the TUI prompt line.
  log.deferUntilContext();
  pi.on("session_start", async (_event, ctx) => {
    log.useUiSink(ctx);
  });

  const config: ImageFitConfig = readConfigFromEnv();

  if (config.disabled) {
    log.info("[pi-image-fit] disabled via PI_IMAGE_FIT_DISABLE");
    return;
  }

  // Best-effort orphan sweep on load. Errors swallowed-and-logged
  // internally. Fire-and-forget — we do not block extension load on it.
  cleanupOrphans().catch(() => {
    /* already logged by cleanupOrphans */
  });

  // Second interception seam: fit oversize ImageContent of any origin
  // (tool_result / user-pasted / historical) before each LLM call. Runs
  // every turn, so it is reload-safe (rescues already-persisted oversize
  // sessions) but must stay cheap — the cheap-probe gate + content-hash
  // cache keep the steady state to a header parse / hash + map lookup.
  const contentCache = new ContentCache();
  pi.on("context", async (event, ctx) => {
    log.useUiSink(ctx);
    try {
      // event.messages is pi's deep copy (safe to mutate in place); the same
      // reference is returned when any block changed. The cast bridges pi's
      // AgentMessage[] and our structural MessageLike[] view.
      const patched = await fitContextMessages(event.messages as MessageLike[], config, contentCache);
      return patched ? { messages: patched as unknown as typeof event.messages } : undefined;
    } catch (err) {
      // Last-resort catch — per-block failures are already isolated and
      // logged inside fitContextMessages; reaching here means something
      // above the block loop threw. Fail open: leave messages unmodified.
      const msg = err instanceof Error ? err.message : String(err);
      log.warn(`[pi-image-fit] WARN context handler error: ${msg}`);
      return undefined;
    }
  });

  // Session scope is established lazily: the first tool_call we see
  // pulls sessionId from ctx.sessionManager (if available) or falls
  // back to `pid-<process.pid>`. We cache the scope per session id so
  // that mid-session changes (resume into a different session) get a
  // fresh dir.
  let cachedScope: { sessionId: string; scope: CacheScope } | null = null;

  function getScopeFor(ctx: unknown): CacheScope {
    const sessionId = readSessionIdFromCtx(ctx);
    if (!cachedScope || cachedScope.sessionId !== sessionId) {
      cachedScope = { sessionId, scope: scopeFor(sessionId) };
    }
    return cachedScope.scope;
  }

  pi.on("tool_call", async (event, ctx) => {
    log.useUiSink(ctx);
    // Fast-path gates. None of these touch the filesystem.
    if (event.toolName !== "read") return;
    const srcPath = event.input?.path;
    if (typeof srcPath !== "string" || srcPath.length === 0) return;
    if (!isImagePath(srcPath)) return;

    try {
      await maybeResize(srcPath, event, ctx, config, getScopeFor);
    } catch (err) {
      // Last-resort catch — every internal step already logs its own
      // warning, but a thrown error here means we missed one. Log and
      // fall through; event.input.path is whatever the deepest mutation
      // left it (callee responsibility to restore on partial failure).
      const msg = err instanceof Error ? err.message : String(err);
      log.warn(`[pi-image-fit] WARN unexpected error for ${srcPath}: ${msg}`);
    }
  });

  pi.on("session_shutdown", async () => {
    if (cachedScope) {
      await cleanupSession(cachedScope.scope);
      cachedScope = null;
    }
  });
}

/**
 * Core resize pipeline. Mutates `event.input.path` on success;
 * leaves it untouched on any failure (logs once and returns).
 */
async function maybeResize(
  srcPath: string,
  event: { input: { path: string } },
  ctx: unknown,
  config: ImageFitConfig,
  getScopeFor: (ctx: unknown) => CacheScope,
): Promise<void> {
  // Stat: get bytes + mtime. ENOENT and friends → fall through to
  // built-in Read which produces the appropriate user-facing error.
  let bytes: number;
  let mtimeMs: number;
  try {
    const st = await fs.stat(srcPath);
    if (!st.isFile()) return;
    bytes = st.size;
    mtimeMs = st.mtimeMs;
  } catch (err) {
    // Source file missing or unreadable — let built-in Read handle the error.
    // No warning: this is pi's normal Read-error path, not an extension fault.
    void err;
    return;
  }

  // Byte-size short-circuit: if the source is already under the byte
  // ceiling AND the (presumed) long edge cannot exceed maxEdge without
  // a dimension probe, we'd still need to probe. Probe once and decide.
  const dims = await probeDims(srcPath);
  if (!dims) {
    // Jimp couldn't decode — likely corrupted or unsupported variant.
    // Fall through to built-in Read which will surface the file as-is.
    log.warn(`[pi-image-fit] WARN could not decode ${srcPath}; passing through original`);
    return;
  }

  if (!needsResize({ bytes, maxBytes: config.maxBytes, dims, maxEdge: config.maxEdge })) {
    // Already-small image — pass through untouched. No log line.
    return;
  }

  // Resize is needed. Compute cache key + output path.
  const { ext: outExt } = outputFormatFor(srcPath);
  const absPath = path.resolve(srcPath);
  const key = cacheKey({
    absPath,
    mtimeMs,
    maxEdge: config.maxEdge,
    maxBytes: config.maxBytes,
    quality: config.quality,
  });
  const scope = getScopeFor(ctx);
  const dstPath = scope.filePath(key, outExt);

  // Cache hit: rewrite path, no work.
  if (await hasCached(scope, key, outExt)) {
    event.input.path = dstPath;
    return;
  }

  // Cache miss: ensure dir, resize, rewrite path, log once.
  try {
    await ensureDir(scope.dir);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    log.warn(`[pi-image-fit] WARN could not create cache dir ${scope.dir}: ${msg}; passing through original`);
    return;
  }

  try {
    const result = await resizeToFile(srcPath, dstPath, {
      maxEdge: config.maxEdge,
      quality: config.quality,
    });
    event.input.path = dstPath;
    log.info(
      `[pi-image-fit] ${srcPath} ${result.srcDims.width}\u00d7${result.srcDims.height} ${formatBytes(bytes)} \u2192 ${result.dstDims.width}\u00d7${result.dstDims.height} ${formatBytes(result.dstBytes)}`,
    );
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    // Defensive cleanup: a partial write would leave a corrupt file
    // matching the cache key, poisoning later reads. Best-effort unlink.
    try {
      await fs.unlink(dstPath);
    } catch {
      /* ignore */
    }
    log.warn(`[pi-image-fit] WARN resize failed for ${srcPath}: ${msg}; passing through original`);
    // event.input.path was not mutated yet — original path stands.
  }
}

/** Minimal structural view of a message block we care about. */
interface ImageBlockLike {
  type: string;
  data: string;
  mimeType: string;
}

/** Minimal structural view of a message carrying content blocks. */
interface MessageLike {
  content?: unknown;
}

/** Per-block target policy shared by both full-res fitting and history compaction. */
interface BlockFitTarget {
  readonly maxEdge: number;
  readonly maxBytes: number;
  readonly quality: number;
  /** When set, forces lossy JPEG conversion even for PNG inputs (history compaction). */
  readonly forceFormat?: "jpeg";
}

function collectImageBlocks(messages: readonly MessageLike[]): ImageBlockLike[] {
  const blocks: ImageBlockLike[] = [];
  for (const message of messages) {
    const content = message?.content;
    // A UserMessage.content may be a plain string (no image) — skip it.
    if (!Array.isArray(content)) continue;
    for (const block of content) {
      if (isImageBlock(block)) blocks.push(block);
    }
  }
  return blocks;
}

function targetForBlock(config: ImageFitConfig, isHistorical: boolean): BlockFitTarget {
  if (isHistorical) {
    return {
      maxEdge: Math.min(config.maxEdge, config.historyMaxEdge),
      maxBytes: config.maxBytes,
      quality: config.historyQuality,
      forceFormat: "jpeg",
    };
  }
  return {
    maxEdge: config.maxEdge,
    maxBytes: config.maxBytes,
    quality: config.quality,
  };
}

/**
 * Role-agnostic `context`-seam core: walk every message's content blocks,
 * fit each candidate `image` block in place, and return the (mutated) message
 * list only when at least one block changed — otherwise `undefined` so pi keeps
 * the original list.
 *
 * When `config.keepRecentImages > 0` and the context contains more than
 * `keepRecentImages` image blocks, only the newest `keepRecentImages` blocks
 * stay at full resolution (`maxEdge` / `maxBytes` / `quality`). Every older
 * image block uses the compact historical target (`historyMaxEdge` /
 * `historyQuality` JPEG), keeping multi-screenshot sessions well below
 * upstream body limits without rewriting the on-disk transcript.
 *
 * Each block is isolated in its own try/catch (fail-open, single WARN per
 * failed block) so one bad image never blocks its siblings.
 *
 * Exported for unit tests (spy on `resize.*` / `ContentCache.prototype.*`).
 * Design: D4 (cheap-probe gate), D5 (role-agnostic traversal), D6 (fail-open).
 */
export async function fitContextMessages(
  messages: readonly MessageLike[],
  config: ImageFitConfig,
  cache: ContentCache,
): Promise<MessageLike[] | undefined> {
  const imageBlocks = collectImageBlocks(messages);
  if (imageBlocks.length === 0) return undefined;

  const keepRecent = config.keepRecentImages ?? 0;
  const compactBefore = keepRecent > 0 ? Math.max(0, imageBlocks.length - keepRecent) : 0;

  let changed = false;
  for (let i = 0; i < imageBlocks.length; i++) {
    const block = imageBlocks[i];
    const target = targetForBlock(config, i < compactBefore);
    try {
      const fitted = await fitImageBlock(block, target, cache);
      if (fitted) {
        block.data = fitted.data;
        block.mimeType = fitted.mimeType;
        changed = true;
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      log.warn(`[pi-image-fit] WARN could not fit image block (${block.mimeType}): ${msg}`);
    }
  }
  return changed ? (messages as MessageLike[]) : undefined;
}

function isImageBlock(block: unknown): block is ImageBlockLike {
  return (
    typeof block === "object" &&
    block !== null &&
    (block as { type?: unknown }).type === "image" &&
    typeof (block as { data?: unknown }).data === "string" &&
    typeof (block as { mimeType?: unknown }).mimeType === "string"
  );
}

/**
 * Cheap header dimension probe with jimp fallback. Throws only when an
 * undecodable block exceeds `maxBytes`; smaller undecodable blocks return null.
 */
async function resolveBlockDims(
  buf: Buffer,
  bytes: number,
  maxBytes: number,
): Promise<resize.ImageDims | null> {
  const dims = resize.probeDimsFromHeader(buf) ?? (await resize.probeDimsFromBuffer(buf));
  if (!dims && bytes > maxBytes) throw new Error("undecodable image bytes");
  return dims;
}

/**
 * Fit a single image block against a `BlockFitTarget` (either full-resolution
 * primary limits or compact historical JPEG thumbnail limits). Returns the
 * replacement `{ data, mimeType }` on resize/re-encode (or cache hit), or
 * `null` when the block already satisfies the target (steady-state path —
 * header probe only, no hash, no cache, no jimp decode). Throws only on an
 * undecodable oversize block (caller logs one WARN).
 */
async function fitImageBlock(
  block: ImageBlockLike,
  target: BlockFitTarget,
  cache: ContentCache,
): Promise<{ data: string; mimeType: string } | null> {
  const buf = Buffer.from(block.data, "base64");
  const bytes = resize.estimateBytesFromBase64(block.data);
  const dims = await resolveBlockDims(buf, bytes, target.maxBytes);
  if (!dims) return null;

  const out =
    target.forceFormat === "jpeg"
      ? { format: "jpeg" as const, mime: "image/jpeg" }
      : resize.outputFormatForMime(block.mimeType);
  const oversize = needsResize({
    bytes,
    maxBytes: target.maxBytes,
    dims,
    maxEdge: target.maxEdge,
  });
  const needsFormatCompaction =
    target.forceFormat !== undefined && block.mimeType.trim().toLowerCase() !== out.mime;

  if (!oversize && !needsFormatCompaction) {
    return null; // already within target — no hash, no cache, no decode
  }

  // Candidate: hash → cache lookup → resize on miss.
  const key = cache.keyFor(block.data, block.mimeType, {
    maxEdge: target.maxEdge,
    maxBytes: target.maxBytes,
    quality: target.quality,
    outputFormat: target.forceFormat,
  });
  const hit = cache.get(key);
  if (hit) {
    return hit.data === block.data && hit.mimeType === block.mimeType ? null : hit;
  }

  const { data } = await resize.resizeBuffer(
    buf,
    { maxEdge: target.maxEdge, quality: target.quality },
    out.format,
  );
  // Format-only compaction must never inflate an already-tiny image (e.g. a
  // small flat PNG icon whose JPEG is larger). Cache the no-op decision so
  // subsequent turns skip re-encoding.
  // Likewise discard a re-encode that is no smaller than the original yet
  // still over the byte cap (history-only edge shrink can inflate tiny inputs).
  if ((!oversize && data.length >= bytes) || (data.length >= bytes && data.length > target.maxBytes)) {
    cache.set(key, { data: block.data, mimeType: block.mimeType });
    return null;
  }

  const entry = { data: data.toString("base64"), mimeType: out.mime };
  cache.set(key, entry);
  return entry;
}

function readSessionIdFromCtx(ctx: unknown): string {
  try {
    const sm = (ctx as { sessionManager?: { getSessionId?: () => string } } | undefined)?.sessionManager;
    if (sm && typeof sm.getSessionId === "function") {
      const id = sm.getSessionId();
      if (typeof id === "string" && id.length > 0) return id;
    }
  } catch {
    /* ignore */
  }
  return `pid-${process.pid}`;
}

function formatBytes(n: number): string {
  if (n < 1024) return `${n}B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)}KB`;
  return `${(n / (1024 * 1024)).toFixed(1)}MB`;
}
