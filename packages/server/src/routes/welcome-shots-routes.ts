/**
 * Welcome tutorial screenshot routes (inside the universal network guard's `/api/` jurisdiction; tier `operate`,
 * see `shared/route-tiers.ts`): the target of the tutorial's "Refresh screenshots" / "Reset to shipped" actions
 * (home bridge verb `refreshShots`, first-party frames only).
 *
 *   POST /api/welcome-shots/refresh  { lang?: "en"|"hu"|"zh-CN" }  → { success, data: RefreshResult }
 *   POST /api/welcome-shots/reset                                  → { success, data: ResetResult }
 *
 * The work is `welcome/shot-refresh.ts` (child-process capture against THIS server, atomic reset). User-actionable
 * outcomes (no browser driver, a busy runner, a build without the runner) are `200` with `data.ok === false` and a
 * `code` the client turns into a notice; only a malformed request is a `4xx`. The body language is validated against
 * the shipped set — it never reaches the child as free text.
 *
 * See change: add-welcome-tutorial (task 5.8).
 */
import type { FastifyInstance } from "fastify";
import { isWelcomeLang, type RefreshResult, type ResetResult, refreshWelcomeShots, resetWelcomeShots, type ShotDirs } from "../welcome/shot-refresh.js";
import type { NetworkGuard } from "./route-deps.js";

export interface WelcomeShotsRouteDeps {
  networkGuard: NetworkGuard;
  /** The dashboard's own HTTP port: the capture runs against it. */
  port: () => number;
  /** Mints a single-use local-proof code for the capture child (`LocalProofCodeStore.mint`); absent → the child gets none. */
  mintLocalProofCode?: () => string;
  /** Test seam: directories (default = the shipped dir + `~/.pi/dashboard/welcome`). */
  dirs?: Partial<ShotDirs>;
  /** Test seam: shorten the capture timeout. */
  timeoutMs?: number;
}

export function registerWelcomeShotsRoutes(fastify: FastifyInstance, deps: WelcomeShotsRouteDeps): void {
  const { networkGuard } = deps;

  fastify.post<{ Body: { lang?: unknown } | undefined }>(
    "/api/welcome-shots/refresh",
    { preHandler: networkGuard },
    async (request, reply): Promise<{ success: true; data: RefreshResult } | { success: false; error: string }> => {
      const raw = request.body?.lang;
      const lang = raw === undefined ? "en" : raw;
      if (!isWelcomeLang(lang)) {
        reply.code(400);
        return { success: false, error: "lang must be one of en, hu, zh-CN" };
      }
      reply.header("Cache-Control", "no-store");
      const data = await refreshWelcomeShots({
        lang,
        port: deps.port(),
        // A thunk: `refreshWelcomeShots` mints only when it will really spawn, so a refused call mints nothing.
        ...(deps.mintLocalProofCode ? { mintLocalProofCode: deps.mintLocalProofCode } : {}),
        ...deps.dirs,
        ...(deps.timeoutMs !== undefined ? { timeoutMs: deps.timeoutMs } : {}),
      });
      return { success: true, data };
    },
  );

  fastify.post("/api/welcome-shots/reset", { preHandler: networkGuard }, async (_request, reply): Promise<{ success: true; data: ResetResult }> => {
    reply.header("Cache-Control", "no-store");
    return { success: true, data: resetWelcomeShots(deps.dirs) };
  });
}
