/**
 * Shared helpers of `resolve-mention-endpoint.test.ts` and its `resolve-mention-endpoint.budget.test.ts`
 * sibling: the Fastify app over `registerFileRoutes` and the batch-route constants/types.
 *
 * See change: migrate-budget-assertions (B-srv-119/120; design D3).
 */
import Fastify, { type FastifyInstance } from "fastify";
import type { MentionFuzzyIndex } from "../../lib/mention-fuzzy-index.js";
import { registerFileRoutes } from "../../routes/file-routes.js";

export const BATCH = "/api/file/resolve-mentions";

export type BatchItem = { mention: string; toolCwd?: string; reRooted?: string };

export function makeApp(cwds: string[], pinned: string[] = [], mentionFuzzyIndex?: MentionFuzzyIndex): FastifyInstance {
  const app = Fastify({ logger: false });
  registerFileRoutes(app, {
    sessionManager: { listAll: () => cwds.map((cwd) => ({ cwd })) } as any,
    preferencesStore: { getPinnedDirectories: () => pinned } as any,
    networkGuard: async () => undefined,
    ...(mentionFuzzyIndex ? { mentionFuzzyIndex } : {}),
  });
  return app;
}
