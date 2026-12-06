// Definitions of the kernel's two tools, `context_search` and `context_get`.
// K1 scope only: names and parameter schemas (design K7/K10) so registration,
// activation and ownership follow the activation state. `execute` is a
// placeholder until the retrieval tasks land (groups 9–10), except that a session
// without a docs provider answers `(docs unavailable)` (design K4, registry skew).
// See change: context-manager-kernel (tasks 3.6, 6.4).
import { Type } from "typebox";
import { hasDocsProvider } from "./registry.js";

export const CONTEXT_TOOL_NAMES: readonly string[] = ["context_search", "context_get"];

const pending = (name: string) => ({
  content: [{ type: "text" as const, text: `${name}: retrieval is not wired yet` }],
  details: {},
});

/** Fresh definitions (each carries its own `parameters` object: the kernel's registration identity, K4). */
export function contextToolDefinitions() {
  return [
    {
      name: "context_search",
      label: "Context Search",
      description: "Search the project's context scopes (docs, lessons, git) with one query.",
      parameters: Type.Object({
        query: Type.String(),
        scope: Type.Optional(Type.Union([Type.String(), Type.Array(Type.String())])),
        limit: Type.Optional(Type.Number()),
        format: Type.Optional(Type.String()),
        doc_type: Type.Optional(Type.String()),
        kind: Type.Optional(Type.String()),
      }),
      execute: async (_id: string, params: { scope?: string | string[] }, _signal: unknown, _onUpdate: unknown, ctx: { sessionManager: object }) => {
        const scopes = params.scope === undefined ? ["docs"] : [params.scope].flat();
        if (scopes.includes("docs") && !hasDocsProvider(ctx.sessionManager)) {
          return { content: [{ type: "text" as const, text: "(docs unavailable)" }], details: { outcomes: { docs: "unavailable" } } };
        }
        return pending("context_search");
      },
    },
    {
      name: "context_get",
      label: "Context Get",
      description: "Fetch one context item (a docs or lessons section, a git commit, PR or issue) by reference.",
      parameters: Type.Object({
        ref: Type.String(),
        scope: Type.Optional(Type.String()),
        section: Type.Optional(Type.String()),
        neighbors: Type.Optional(Type.Number()),
      }),
      execute: async () => pending("context_get"),
    },
  ];
}
