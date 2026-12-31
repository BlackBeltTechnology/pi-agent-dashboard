/**
 * Pure mappings from mermaid's semantic model to the Deck IR enums.
 *
 * Kept browser-free so both the harvest harness (bundled by esbuild) and the
 * unit tests can import them. Mermaid's `vertex.type`, edge `stroke` and
 * sequence `arrow` names are the pinned scheme (see design D2).
 */
import type { EdgeKind, NodeShape } from "../../ir/types.js";

/** Mermaid `vertex.type` → IR `NodeShape`. Unknown shapes fall back to `rect`. */
export function mapNodeShape(mermaidType: string | undefined): NodeShape {
  switch (mermaidType) {
    case "square":
    case "rect":
    case "rect_left_inv_arrow":
    case "lean_right":
    case "lean_left":
    case "trapezoid":
    case "inv_trapezoid":
    case "subroutine":
    case "data_rect":
    case "fork":
    case "join":
      return "rect";
    case "round":
      return "round";
    case "stadium":
      return "stadium";
    case "circle":
      return "circle";
    case "doublecircle":
      return "doublecircle";
    case "diamond":
    case "question":
      return "diamond";
    case "hexagon":
      return "hexagon";
    case "cylinder":
    case "cyl":
      return "cylinder";
    default:
      return "rect";
  }
}

/** Mermaid edge `stroke` → IR `EdgeKind`. */
export function mapEdgeKind(stroke: string | undefined): EdgeKind {
  if (stroke === "thick") return "thick";
  if (stroke === "dotted") return "dotted";
  return "normal";
}

/**
 * Mermaid sequence `arrow` name → IR `kind`, or `undefined` for an arrow that is
 * not mapped (half arrows such as `solid_top`). Mapping another name shifts the
 * ids (`m0`, `m1`, …) of the messages after it in existing decks.
 */
export function mapMessageKind(arrow: string | undefined): "solid" | "dotted" | undefined {
  switch (arrow) {
    case "solid":
    case "solid_open":
    case "solid_cross":
    case "solid_point":
    case "bidirectional_solid":
      return "solid";
    case "dotted":
    case "dotted_open":
    case "dotted_cross":
    case "dotted_point":
    case "bidirectional_dotted":
      return "dotted";
    default:
      return undefined;
  }
}
