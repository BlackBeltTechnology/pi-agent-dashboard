// A fake extension that binds a provider record into the kernel's registry slot at every
// `session_start` (so `/reload` re-binds), for the injection suites that need a provider
// other than kb-extension (cue items, an empty provider). See change: context-manager-kernel (tasks 7.4, 7.5).
import { getRegistry } from "../../registry.js";
import type { FakeExtension } from "./fake-pi.js";

type OnApi = { on: (event: string, fn: (ev: unknown, ctx: { sessionManager: object }) => void) => void };

export const providerExtension = (owner: string, record: () => Record<string, unknown>): FakeExtension => ({
  name: owner,
  factory: (pi) => {
    (pi as unknown as OnApi).on("session_start", (_ev, ctx) => {
      const registry = getRegistry();
      if (registry) registry.slot(ctx.sessionManager).providers[owner] = record();
    });
  },
});
