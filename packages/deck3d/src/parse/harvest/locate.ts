/**
 * Pairs mermaid's vertices with their rendered elements. Browser-free (no DOM
 * or mermaid import), so the rule is unit-tested; `harness.ts` takes its nodes
 * only from here. See change: upgrade-mermaid-13 (design D5).
 */

/** The part of `Element` this needs. */
export interface Located {
  getAttribute(name: string): string | null;
}

/**
 * Every vertex with the element whose `data-id` is exactly its id. A vertex
 * without an element is an error that names it. A subgraph used as an edge
 * endpoint is listed as a vertex too, but drawn as a cluster: it is skipped.
 */
export function locateVertices<V extends { id: string }, E extends Located>(
  vertices: readonly V[],
  subgraphs: ReadonlyArray<{ id: string }>,
  elements: readonly E[],
): Array<{ vertex: V; element: E }> {
  const subgraphIds = new Set(subgraphs.map((s) => s.id));
  const byId = new Map(elements.map((e) => [e.getAttribute("data-id"), e]));
  return vertices
    .filter((v) => !subgraphIds.has(v.id))
    .map((vertex) => {
      const element = byId.get(vertex.id);
      if (!element) throw new Error(`mermaid rendered no element for node "${vertex.id}"`);
      return { vertex, element };
    });
}
