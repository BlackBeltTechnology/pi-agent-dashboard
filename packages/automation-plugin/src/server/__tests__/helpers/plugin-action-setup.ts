/**
 * `plugin_action` handler harness shared by `plugin-action-handler.test.ts` and
 * `plugin-action-handler.budget.test.ts`: registers the plugin against a stub ctx and
 * returns the captured browser handler plus the logger spies.
 * See change: migrate-budget-assertions (B-automation-04).
 */
import { type Mock, vi } from "vitest";
import registerPlugin from "../../index.js";

export type Handler = (msg: unknown) => void;
type PluginCtx = Parameters<typeof registerPlugin>[0];
type LogSpy = Mock<(...args: any[]) => any>;

export async function setup(
  known: string[] = [],
): Promise<{ handler: Handler; logger: { info: LogSpy; warn: LogSpy; error: LogSpy }; ctx: PluginCtx }> {
  let handler: Handler | undefined;
  const logger = { info: vi.fn(), warn: vi.fn(), error: vi.fn() };
  const fastify = { get: vi.fn(), post: vi.fn(), put: vi.fn(), delete: vi.fn() };
  const ctx = {
    logger,
    provide: vi.fn(),
    consume: vi.fn((key: string) => (key === "host.knownFolderCwds" ? () => known : undefined)),
    consumeAll: vi.fn(() => []),
    getPluginConfig: vi.fn(() => ({})),
    sessionManager: { listAll: () => [], getSession: () => undefined },
    fastify,
    spawnSession: vi.fn(),
    abortSpawnedRun: vi.fn(),
    emitEventToSession: vi.fn(),
    sendToSession: vi.fn(),
    onEvent: vi.fn(),
    onSessionEnded: vi.fn(),
    registerBrowserHandler: (type: string, h: Handler) => {
      if (type === "plugin_action") handler = h;
    },
  } as unknown as PluginCtx;
  await registerPlugin(ctx);
  if (!handler) throw new Error("plugin_action handler not registered");
  return { handler, logger, ctx };
}
