/**
 * pi-dashboard-codegraph extension entry point — the CODE plane.
 *
 * Registers the `codegraph_explore` native tool (code-structure / "who calls X" / blast radius)
 * over the local CodeGraph CLI via `codegraph-driver`, and a `tool_result` write-hook that
 * schedules a debounced per-cwd `sync`. Pull-based, no daemon, per-worktree index, graceful
 * degradation when the binary or index is absent. Independent of the kb (docs-plane) packages.
 *
 * See change: add-codegraph-code-plane.
 */
import { createDriver } from "@blackbelt-technology/pi-dashboard-codegraph-driver";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { Type } from "typebox";
import { createLifecycle, DEFAULT_DEBOUNCE_MS, DEFAULT_RECONCILE_BUDGET_MS } from "./lifecycle.js";

type Ctx = { cwd?: string };

const WRITE_TOOLS = new Set(["write", "edit"]);

const envInt = (v: string | undefined, fallback: number): number => {
  const n = Number.parseInt(v ?? "", 10);
  return Number.isFinite(n) && n >= 0 ? n : fallback;
};

export default function codegraphExtension(pi: ExtensionAPI): void {
  const driver = createDriver({
    queryTimeoutMs: envInt(process.env.CODEGRAPH_QUERY_TIMEOUT_MS, 10_000),
    // The driver logs nothing itself: one line per failed writer (cwd, op, code, exit code, stderr tail) in this process too.
    onFailure: (e) =>
      console.error(
        `[codegraph-extension] ${e.op ?? "writer"} failed for ${e.cwd}: ${e.code ?? "error"}${e.exitCode != null ? ` (exit ${e.exitCode})` : ""}${e.stderr ? ` — ${e.stderr.trim().split("\n").slice(-3).join(" | ")}` : ""}`,
      ),
  });
  const lifecycle = createLifecycle(driver, {
    debounceMs: envInt(process.env.CODEGRAPH_SYNC_DEBOUNCE_MS, DEFAULT_DEBOUNCE_MS),
    reconcileBudgetMs: envInt(process.env.CODEGRAPH_RECONCILE_BUDGET_MS, DEFAULT_RECONCILE_BUDGET_MS),
  });

  pi.registerTool({
    name: "codegraph_explore",
    label: "CodeGraph Explore",
    description:
      "Explore CODE structure with CodeGraph (tree-sitter symbol graph over the source): where a symbol is defined, who calls it, " +
      "what it calls, and the blast radius of changing it — relevant symbols' source plus call paths in one shot. " +
      "Matching is lexical over symbol/file names and indexed code words, not semantic: query with identifiers (e.g. `createLifecycle scheduleSync`), not prose questions. " +
      "If CodeGraph is not installed or the worktree's index is still building (the first build runs in the background and can take minutes), " +
      "the result says so and you should use the built-in tools. For documentation questions use kb_search instead.",
    promptSnippet: "Explore code structure: symbols, callers/callees, blast radius (CodeGraph)",
    promptGuidelines: [
      "Use codegraph_explore for code-structure questions — 'who calls X', 'what does X call', 'what breaks if I change X', 'where is symbol X defined'. Use kb_search for documentation questions ('where is X documented', 'how does Y work').",
      "codegraph_explore matches identifiers lexically: pass symbol/file names, not natural-language questions. When it reports CodeGraph is absent or the index is building, fall back to rg/read.",
    ],
    parameters: Type.Object({
      query: Type.String({ description: "Symbol / file identifiers to explore, e.g. `scheduleSync createLifecycle`" }),
    }),
    async execute(_id: string, params: { query: string }, signal: AbortSignal | undefined, _onUpdate: unknown, ctx: Ctx) {
      const cwd = ctx?.cwd ?? process.cwd();
      try {
        const r = await lifecycle.explore(cwd, typeof params.query === "string" ? params.query : "", signal);
        return { content: [{ type: "text" as const, text: r.text }], details: r.details };
      } catch (e) {
        // The lifecycle never throws by contract; this is the last-resort seam so an agent turn is never broken.
        return { content: [{ type: "text" as const, text: `CodeGraph failed unexpectedly (${(e as Error).message}). Use the built-in tools.` }], details: { kind: "error" } };
      }
    },
  });

  pi.on("tool_result", async (event, ctx) => {
    const e = event as { toolName?: string; isError?: boolean; input?: { path?: unknown } };
    if (!WRITE_TOOLS.has(e.toolName ?? "") || e.isError) return;
    const p = e.input?.path;
    if (typeof p !== "string" || !p) return;
    lifecycle.scheduleSync((ctx as Ctx)?.cwd ?? process.cwd(), p);
  });

  pi.on("session_shutdown", async () => {
    lifecycle.shutdown();
  });
}
