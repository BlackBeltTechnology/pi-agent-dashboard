// Definitions of the kernel's two tools, `context_search` and `context_get`.
// K1 scope only: names and parameter schemas (design K7/K10) so registration,
// activation and ownership follow the activation state. `execute` is a
// placeholder until the retrieval tasks land (groups 9–10).
// See change: context-manager-kernel (task 3.6).
import { Type } from "typebox";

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
      execute: async () => pending("context_search"),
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
