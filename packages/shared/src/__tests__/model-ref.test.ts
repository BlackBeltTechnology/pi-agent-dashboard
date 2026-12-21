import { describe, expect, it } from "vitest";
import { parseModelRef, THINKING_LEVELS } from "../model-ref.js";

describe("parseModelRef — value grammar", () => {
  it("E1: role ref with canonical level", () => {
    expect(parseModelRef("@coding:high")).toEqual({ kind: "role", role: "coding", level: "high" });
  });
  it("role ref without level", () => {
    expect(parseModelRef("@fast")).toEqual({ kind: "role", role: "fast" });
  });
  it("E2: colon inside a model id is not a level", () => {
    expect(parseModelRef("openrouter/vendor:free")).toEqual({
      kind: "direct",
      model: "openrouter/vendor:free",
    });
  });
  it("direct ref splits a canonical level", () => {
    expect(parseModelRef("anthropic/claude-sonnet-4-5:high")).toEqual({
      kind: "direct",
      model: "anthropic/claude-sonnet-4-5",
      level: "high",
    });
  });
  it("E3: invalid role refs are rejected", () => {
    for (const v of ["@bad name", "@", "@fast:", "@a/b", "@:high"]) {
      expect(parseModelRef(v).kind).toBe("invalid");
    }
  });
  it("role with non-canonical suffix is invalid", () => {
    expect(parseModelRef("@fast:free").kind).toBe("invalid");
  });
  it("THINKING_LEVELS is the canonical list", () => {
    expect(THINKING_LEVELS).toEqual(["off", "minimal", "low", "medium", "high", "xhigh", "max"]);
  });
});
