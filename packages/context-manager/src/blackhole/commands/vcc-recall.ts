// Forked from pi-blackhole v0.6.0 src/commands/vcc-recall.ts (MIT, © 2026 k0valik).
/**
 * /context recall command (upstream: /blackhole-recall) — the same recall service as the agent tool.
 *
 * The command only extracts source:/page: modifiers and passes the remaining
 * text through the shared leading-ref grammar. Old scope:/mode: tokens are
 * literal search text; there is no command-only search path.
 */
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { detectContextWindow } from "../core/context-window.js";
import { getActiveLineageEntryIds } from "../core/lineage.js";
import { DEFAULT_RECALL_RESPONSE_MAX_CHARS } from "../core/recall-budget.js";
import { parseRecallModifiers } from "../core/recall-refs.js";
import { runRecall } from "../core/recall-service.js";
import type { Entry } from "../om/ledger/types.js";

export const registerVccRecallCommand = (
  pi: ExtensionAPI,
  omRuntime?: { config?: { recallResponseMaxChars?: number } },
) => {
  pi.registerCommand("context recall", {
    description:
      "Search active-lineage session history or open refs. Usage: /context recall [#refs...] [query] [source:file] [page:N]",
    handler: async (args: string, ctx) => {
      const sessionFile = ctx.sessionManager.getSessionFile();
      if (!sessionFile) {
        ctx.ui.notify("No session file available.", "error");
        return;
      }

      const parsed = parseRecallModifiers(args.trim());
      if (parsed.error) {
        pi.sendMessage(
          { customType: "blackhole-recall", content: parsed.error, display: true },
          { triggerTurn: true },
        );
        return;
      }

      const branchEntries = (ctx.sessionManager.getBranch?.() ?? []) as Entry[];
      const lineageEntryIds = getActiveLineageEntryIds(ctx.sessionManager);
      const contextWindow = detectContextWindow(ctx.sessionManager);
      const text = await runRecall(
        {
          query: parsed.text || undefined,
          source: parsed.source,
          page: parsed.page,
        },
        {
          sessionFile,
          branchEntries,
          lineageEntryIds,
          maxChars: omRuntime?.config?.recallResponseMaxChars ?? DEFAULT_RECALL_RESPONSE_MAX_CHARS,
          contextWindow,
        },
      );
      pi.sendMessage(
        { customType: "blackhole-recall", content: text, display: true },
        { triggerTurn: true },
      );
    },
  });
};
