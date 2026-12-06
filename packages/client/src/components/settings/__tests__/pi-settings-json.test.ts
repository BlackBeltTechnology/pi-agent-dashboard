/**
 * Pure pi JSON editor helpers. Names carry the tasks.md scenario id and the test-plan row.
 * See change: redesign-settings-ux-and-onboarding (task 14.2).
 */
import { describe, expect, it } from "vitest";
import { formatJson, fromDisplayPaths, parseJsonError, toDisplayPaths } from "../pi-settings-json.js";

const HOME = "/Users/dana";
const VALUES = ["/Users/dana/code/x", "/Users/dana", "/Users/danaX/code", "/opt/x", "~/code/my-ext"];
const doc = (v: string) => `{\n  "packages": ["${v}"]\n}\n`;

describe("19.64 AE64 JSON editor home paths (BVA)", () => {
  it("displays the home folder as ~ and leaves look-alikes and outside paths alone", () => {
    const shown = VALUES.map((v) => /"([^"]+)"\]/.exec(toDisplayPaths(doc(v), HOME))![1]);
    expect(shown).toEqual(["~/code/x", "~", "/Users/danaX/code", "/opt/x", "~/code/my-ext"]);
  });

  it("saves every original string unchanged (display only)", () => {
    for (const v of VALUES) {
      const original = doc(v);
      const edited = toDisplayPaths(original, HOME);
      expect(fromDisplayPaths(edited, original, HOME)).toBe(original);
    }
  });

  it("keeps a ~/ path the user typed as typed, even though the file holds none", () => {
    const original = doc("/opt/x");
    expect(fromDisplayPaths(doc("~/code/new"), original, HOME)).toBe(doc("~/code/new"));
  });
});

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
