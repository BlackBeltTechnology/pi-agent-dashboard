/**
 * Folder home marker routes (inside the universal network guard's `/api/` jurisdiction):
 *
 *   GET /api/folder-home?cwd=<abs>  → `{ success, data: FolderHomeData }`
 *       400 bad cwd · 403 cwd is not a pinned/workspace folder · `data.state` ok|none|invalid
 *   GET|HEAD /api/home/:dirId/*     → file bytes of the marker directory
 *       404 unknown dirId, traversal, symlink-out, missing, not a file · 413 over the size cap
 *
 * The file route is the PARENT's fetch target (the sandboxed frame has an opaque origin and
 * cannot authenticate): it never adds `Access-Control-Allow-Origin`, resolves every path
 * through `lib/path-containment.ts` (realpath both sides), and answers scriptable media types
 * with the sandbox CSP so a direct navigation cannot run script in the dashboard origin.
 * Callers are authenticated by `networkGuard` (cookie or paired-device bearer); the welcome
 * directory lives under `~/.pi/dashboard/`, so its reads run with the dashboard-state
 * "gated" tier admitted (a bearer is not a login session) — the "always" tier still refuses.
 *
 * See change: add-welcome-tutorial.
 */
import fs from "node:fs/promises";
import path from "node:path";
import type { FastifyInstance, FastifyReply } from "fastify";
import { readFileStateChecked, runWithStateCaller } from "../lib/dashboard-state-guard.js";
import type { FolderHomeRegistry } from "../lib/folder-home.js";
import { extToContentType } from "../lib/mime-types.js";
import { isAllowedReal } from "../lib/path-containment.js";
import { isScriptableMediaType, RAW_SANDBOX_CSP } from "./file-routes.js";
import type { NetworkGuard } from "./route-deps.js";

/** Per-file ceiling: tutorial pages are single-file builds, shots are WebP crops. */
export const HOME_FILE_MAX_BYTES = 20 * 1024 * 1024;

export interface FolderHomeRouteDeps {
  networkGuard: NetworkGuard;
  registry: FolderHomeRegistry;
  /** True for the welcome dir (its gated dashboard-state tier is admitted for authenticated callers). */
  isWelcomeDir?: (cwd: string) => boolean;
}

/** Types a tutorial may ship beyond the shared raw table (lazy chunks, styles, fonts). */
const EXTRA_TYPES: Record<string, string> = {
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".woff2": "font/woff2",
  ".avif": "image/avif",
};

export function homeContentType(ext: string): string {
  return EXTRA_TYPES[ext.toLowerCase()] ?? extToContentType(ext);
}

/** Reject empty, NUL, backslash and any `.` / `..` segment before touching the filesystem. */
function isPlainRelPath(rel: string | undefined): rel is string {
  if (!rel || rel.includes("\0") || rel.includes("\\")) return false;
  return !rel.split("/").some((seg) => seg === ".." || seg === ".");
}

/** Content type + hardening headers. Never an `Access-Control-Allow-Origin`. */
function setFileHeaders(reply: FastifyReply, contentType: string): void {
  reply.header("Content-Type", contentType);
  reply.header("X-Content-Type-Options", "nosniff");
  reply.header("Cache-Control", "private, no-cache");
  if (isScriptableMediaType(contentType)) reply.header("Content-Security-Policy", RAW_SANDBOX_CSP);
}

/** Admitted caller used for the welcome dir: the gated tier passes, the always-refused tier does not. */
const ADMITTED_CALLER = { gatedAdmitted: () => true, unproven: () => false } as const;

export function registerFolderHomeRoutes(fastify: FastifyInstance, deps: FolderHomeRouteDeps): void {
  const { networkGuard, registry } = deps;

  fastify.get<{ Querystring: { cwd?: string } }>(
    "/api/folder-home",
    { preHandler: networkGuard },
    async (request, reply) => {
      const cwd = request.query.cwd;
      if (typeof cwd !== "string" || cwd.length === 0 || !path.isAbsolute(cwd)) {
        reply.code(400);
        return { success: false, error: "cwd must be an absolute path" };
      }
      const data = await registry.lookup(cwd);
      if (data === null) {
        reply.code(403);
        return { success: false, error: "cwd not allowed", reason: "cwd is not a pinned directory or workspace folder." };
      }
      reply.header("Cache-Control", "no-store");
      return { success: true, data };
    },
  );

  fastify.get<{ Params: { dirId: string; "*": string } }>(
    "/api/home/:dirId/*",
    { preHandler: networkGuard },
    async (request, reply) => {
      const notFound = (): { success: false; error: string } => {
        reply.code(404);
        return { success: false, error: "not found" };
      };
      const dir = await registry.resolveDir(request.params.dirId);
      if (dir === null) return notFound();

      const rel = request.params["*"];
      if (!isPlainRelPath(rel)) return notFound();
      const resolved = path.resolve(dir.cwd, rel);
      const decide = (): Promise<{ allowed: boolean; real: string }> =>
        isAllowedReal(resolved, { anchors: [dir.cwd], skipCheckoutRoots: true });
      const decision = deps.isWelcomeDir?.(dir.cwd) ? await runWithStateCaller(ADMITTED_CALLER, decide) : await decide();
      if (!decision.allowed) return notFound();

      try {
        const stat = await fs.stat(decision.real);
        if (!stat.isFile()) return notFound();
        if (stat.size > HOME_FILE_MAX_BYTES) {
          reply.code(413);
          return { success: false, error: "file too large" };
        }
        const bytes = await readFileStateChecked(decision.real, undefined, { decidedReal: decision.real });
        setFileHeaders(reply, homeContentType(path.extname(decision.real)));
        return reply.send(bytes);
      } catch {
        // Missing, raced away, or refused by the post-open handle check: all indistinguishable 404s.
        return notFound();
      }
    },
  );
}
