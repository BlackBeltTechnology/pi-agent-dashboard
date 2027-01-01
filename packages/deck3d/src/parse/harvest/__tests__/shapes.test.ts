import { describe, expect, it } from "vitest";
import { mapEdgeKind, mapMessageKind, mapNodeShape } from "../shapes.js";

describe("mapNodeShape", () => {
  it.each([
    ["square", "rect"],
    ["rect", "rect"],
    ["round", "round"],
    ["stadium", "stadium"],
    ["circle", "circle"],
    ["doublecircle", "doublecircle"],
    ["diamond", "diamond"],
    ["question", "diamond"],
    ["hexagon", "hexagon"],
    ["cylinder", "cylinder"],
    [undefined, "rect"],
    ["something-else", "rect"],
  ])("maps %s → %s", (input, expected) => {
    expect(mapNodeShape(input as string | undefined)).toBe(expected);
  });
});

describe("mapEdgeKind", () => {
  it("maps thick and dotted, defaults to normal", () => {
    expect(mapEdgeKind("thick")).toBe("thick");
    expect(mapEdgeKind("dotted")).toBe("dotted");
    expect(mapEdgeKind("normal")).toBe("normal");
    expect(mapEdgeKind(undefined)).toBe("normal");
  });
});

describe("mapMessageKind", () => {
  it.each([
    ["solid", "solid"],
    ["solid_open", "solid"],
    ["solid_cross", "solid"],
    ["solid_point", "solid"],
    ["bidirectional_solid", "solid"],
    ["dotted", "dotted"],
    ["dotted_open", "dotted"],
    ["dotted_cross", "dotted"],
    ["dotted_point", "dotted"],
    ["bidirectional_dotted", "dotted"],
    ["solid_top", undefined],
    ["stick_bottom_dotted", undefined],
    [undefined, undefined],
  ])("maps %s → %s", (input, expected) => {
    expect(mapMessageKind(input)).toBe(expected);
  });
});
