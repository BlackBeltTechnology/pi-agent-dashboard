/**
 * X1 — harvest: every vertex gets its own rendered element, or the parse fails.
 * See change: upgrade-mermaid-13 (design D5).
 */
import { describe, expect, it } from "vitest";
import { locateVertices } from "../locate.js";

const element = (id: string) => ({ id, getAttribute: (name: string) => (name === "data-id" ? id : null) });
/** Look-alikes of `A` around it: a longer id and an edge id. */
const ELEMENTS = [element("A-1"), element("A"), element("L_A")];
const SUBGRAPHS = [{ id: "S1" }];

describe("locateVertices", () => {
  it("matches data-id exactly and skips a subgraph used as an edge endpoint", () => {
    const vertices = [{ id: "A" }, { id: "S1" }];
    expect(locateVertices(vertices, SUBGRAPHS, ELEMENTS)).toEqual([{ vertex: vertices[0], element: ELEMENTS[1] }]);
  });

  it("names a vertex that has no element", () => {
    expect(() => locateVertices([{ id: "A" }, { id: "S1" }, { id: "B" }], SUBGRAPHS, ELEMENTS)).toThrow(/"B"/);
  });
});
