/**
 * Shape rules for a bridge-announced server, shared by the bridge and the server handler.
 * See change: enable-remote-preview-origins-by-default (D5; test-plan #RE10, #RE11).
 */
import { describe, expect, it } from "vitest";
import { isValidAnnouncedPath, isValidAnnouncedPort, sanitizeAnnouncedTitle } from "../canvas-server-declare.js";

describe("canvas-server-declare shape rules", () => {
  it("port: integers 1..65535 only", () => {
    for (const p of [1, 5299, 65535]) expect(isValidAnnouncedPort(p), String(p)).toBe(true);
    for (const p of [0, -1, 65536, 1.5, "5299", Number.NaN, Number.POSITIVE_INFINITY, null, undefined, [], {}]) expect(isValidAnnouncedPort(p), String(p)).toBe(false);
  });
  it("path: starts with /, ≤ 256, no ? # control characters or ..", () => {
    for (const p of ["/", "/x/", "/a".repeat(1) + "b".repeat(254)]) expect(isValidAnnouncedPath(p), p).toBe(true);
    expect(isValidAnnouncedPath(`/${"a".repeat(255)}`)).toBe(true);
    expect(isValidAnnouncedPath(`/${"a".repeat(256)}`)).toBe(false);
    for (const p of ["", "x", "/a?b", "/a#b", "/a/../b", "/a\u0001", "/a\u007f", "/a\nb", 5, null, undefined]) expect(isValidAnnouncedPath(p), String(p)).toBe(false);
  });
  it("title: control characters stripped, trimmed, cut to 80, empty/non-string dropped", () => {
    expect(sanitizeAnnouncedTitle("Mock\u0000 site")).toBe("Mock  site");
    expect(sanitizeAnnouncedTitle("  x  ")).toBe("x");
    expect(sanitizeAnnouncedTitle("a".repeat(200))).toHaveLength(80);
    for (const t of ["", "   ", "\u0001", 5, null, undefined]) expect(sanitizeAnnouncedTitle(t), String(t)).toBeUndefined();
  });
});
