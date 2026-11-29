// @vitest-environment node
// The plugin loader requires a DEFAULT export function from the server entry.
import { describe, expect, it } from "vitest";
import entry from "../index.js";

describe("sim-plugin server entry", () => {
  it("default-exports registerPlugin", () => {
    expect(typeof entry).toBe("function");
    expect(entry.name).toBe("registerPlugin");
  });
});
