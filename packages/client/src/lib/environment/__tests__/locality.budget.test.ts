/**
 * Budget lane: `normaliseOrigin` stays linear on adversarial input (CodeQL js/polynomial-redos).
 * See change: add-client-environment-detection.
 */
import { describe, expect, it } from "vitest";
import { normaliseOrigin } from "../locality.js";

describe("normaliseOrigin budget", () => {
  it("normalises 50k trailing slashes in well under 200 ms", () => {
    const remote = "http://192.168.1.99:8000";
    const t = performance.now();
    expect(normaliseOrigin(`${remote}${"/".repeat(50_000)}x`, "http://localhost:8000")).toBe(remote);
    expect(performance.now() - t).toBeLessThan(200);
  });
});
