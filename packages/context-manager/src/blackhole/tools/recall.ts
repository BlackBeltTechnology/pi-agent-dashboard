// Forked from pi-blackhole v0.6.0 src/tools/recall.ts (MIT, © 2026 k0valik).
/**
 * Unified recall tool — thin wrapper over the shared recall service.
 *
 * The service owns ref parsing/resolution, scoped search, pagination, and the
 * response budget. This file only declares the public tool surface.
 */

import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { Type } from "typebox";
import { detectContextWindow } from "../core/context-window.js";
import { getActiveLineageEntryIds } from "../core/lineage.js";
import { DEFAULT_RECALL_RESPONSE_MAX_CHARS } from "../core/recall-budget.js";
import { type RecallSource, runRecall } from "../core/recall-service.js";
import type { Entry } from "../om/ledger/types.js";

interface RecallParams {
  query?: string;
  refs?: string | string[];
  source?: RecallSource;
  page?: number;
}

export function registerRecallTool(
  pi: ExtensionAPI,
  omRuntime?: { config?: { recallResponseMaxChars?: number } },
): void {
  const resolveMaxChars = () =>
    omRuntime?.config?.recallResponseMaxChars ?? DEFAULT_RECALL_RESPONSE_MAX_CHARS;

  pi.registerTool({
    name: "recall",
    label: "Recall",
    description:
      "Search active-lineage session history or open exact refs. Leading refs (#N, #N-M, #N:text/#N:path, sticky mN aliases, 12-hex ids) open entries or memory; with a query they become the search scope, falling back to the whole lineage only when the scope has no matches. source:file lists touched files without a query and searches write/edit content with one.",
    promptSnippet: "Search active-lineage history or open refs; refs+query searches refs first",
    promptGuidelines: [
      "Use `recall` to reopen history or search within a known ref before asking the user to repeat work.",
      "A `recall` refs+query call returns search hits and a scope header, not entry or memory bodies; call `recall` with refs only to open them.",
      "Recall omits refs and search hits already in the current context window; search older history instead of duplicating live context.",
    ],
    parameters: Type.Object({
      query: Type.Optional(
        Type.String({
          description:
            "Search text or regex. Leading refs are parsed; later ref-like text stays query text.",
        }),
      ),
      refs: Type.Optional(
        Type.Union([Type.String(), Type.Array(Type.String())], {
          description:
            "Exact refs to open: #123, #123-147, #123:text, #123:path, a sticky mN alias, or a 12-hex memory id. String or array; invalid tokens are reported and valid refs still open.",
        }),
      ),
      source: Type.Optional(
        Type.String({
          description:
            "all (default) or file (case-insensitive); file with no query lists the touched-file aggregate, with a query searches write/edit content scoped to refs.",
        }),
      ),
      page: Type.Optional(
        Type.Number({
          description:
            "Page number (positive integer, 1-based). Search pages hold 5 hits; refs-only pages hold 10 items; touched-file pages are budget-limited.",
        }),
      ),
    }),
    async execute(_toolCallId, params: RecallParams, _signal, _onUpdate, ctx) {
      const source = typeof params.source === "string" ? params.source.toLowerCase() : undefined;
      if (source !== undefined && source !== "all" && source !== "file") {
        return {
          content: [
            {
              type: "text" as const,
              text: 'source accepts only "all" or "file" (case-insensitive).',
            },
          ],
          details: undefined,
        };
      }
      const sessionFile = ctx.sessionManager.getSessionFile();
      if (!sessionFile) {
        return {
          content: [{ type: "text" as const, text: "No session file available." }],
          details: undefined,
        };
      }
      const branchEntries = (ctx.sessionManager.getBranch?.() ?? []) as Entry[];
      const lineageEntryIds = getActiveLineageEntryIds(ctx.sessionManager);
      const contextWindow = detectContextWindow(ctx.sessionManager);
      const text = await runRecall(
        {
          query: params.query,
          refs: params.refs,
          source: source as RecallSource | undefined,
          page: params.page,
        },
        {
          sessionFile,
          branchEntries,
          lineageEntryIds,
          maxChars: resolveMaxChars(),
          contextWindow,
        },
      );
      return { content: [{ type: "text" as const, text }], details: undefined };
    },
  });
}
