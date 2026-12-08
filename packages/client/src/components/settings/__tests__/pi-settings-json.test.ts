/**
 * Pure pi JSON editor helpers. Names carry the tasks.md scenario id and the test-plan row.
 * See change: redesign-settings-ux-and-onboarding (task 14.2).
 */
import { describe, expect, it } from "vitest";
import { formatJson, offsetOf, overlayLeaves, parseJsonError, patchLeaves, readPath } from "../pi-settings-json.js";

describe("19.66 AE66 JSON errors are located", () => {
  const BAD = '{\n  "a": 1,\n  "defaultThinkingLevel": "medium"\n  "b": 2\n}\n';
  it("reports a missing comma at the end of the previous value (line:col)", () => {
    const err = parseJsonError(BAD);
    expect(err).not.toBeNull();
    expect(err!.line).toBe(3);
    expect(err!.col).toBe(35);
  });
  it("returns null for valid JSON and formats it", () => {
    expect(parseJsonError('{"a":1}')).toBeNull();
    expect(formatJson('{"a":1}')).toBe('{\n  "a": 1\n}\n');
    expect(formatJson(BAD)).toBeNull();
  });
});

describe("19.65 AE65 Form edits overlay onto the JSON text", () => {
  const FILE = '{\n  "steeringMode": "one-at-a-time",\n  "compaction": {\n    "reserveTokens": 100\n  }\n}\n';
  it("sets nested leaves and deletes on null, dropping an emptied parent", () => {
    const out = overlayLeaves(FILE, patchLeaves({ steeringMode: "all", compaction: { reserveTokens: null }, hideThinkingBlock: true }));
    expect(JSON.parse(out as string)).toEqual({ steeringMode: "all", hideThinkingBlock: true });
  });
  it("creates a missing parent and ignores a delete under one", () => {
    const out = overlayLeaves("{}", patchLeaves({ retry: { maxRetries: 3, baseDelayMs: null } }));
    expect(JSON.parse(out as string)).toEqual({ retry: { maxRetries: 3 } });
  });
  it("leaves an invalid draft alone (null) and reads values by path", () => {
    expect(overlayLeaves('{"a":1', patchLeaves({ a: 2 }))).toBeNull();
    expect(readPath({ a: { b: 5 } }, ["a", "b"])).toBe(5);
    expect(readPath({ a: 1 }, ["a", "b"])).toBeUndefined();
  });
  it("offsetOf maps line:col to the character offset", () => {
    expect(offsetOf("ab\ncd\n", 2, 2)).toBe(4);
  });
});
