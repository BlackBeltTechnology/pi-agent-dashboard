/**
 * Manifest `replayEntryTypes`: a plugin declares the persisted custom-entry
 * types it owns. Enabled plugins replay them; every declaring plugin hides
 * them; a malformed value contributes nothing and never throws.
 * See change: update-flows-plugin (D3, G5, G6; test-plan E9).
 */
import fs from "node:fs";
import path from "node:path";
import { isCoreReservedEntryType } from "@blackbelt-technology/pi-dashboard-shared/btw.js";
import { computeReplayEntryTypes } from "@blackbelt-technology/pi-dashboard-shared/dashboard-plugin/replay-entry-types.js";
import { describe, expect, it } from "vitest";
import { ManifestValidationError, validateManifest } from "../manifest-validator.js";

const base = { id: "x", displayName: "X", claims: [] };

function setFor(manifest: unknown, enabled: boolean) {
  const m = validateManifest(manifest);
  return computeReplayEntryTypes([{ replayEntryTypes: m.replayEntryTypes, enabled }]);
}

describe("manifest replayEntryTypes (E9)", () => {
  // The fixture plugin directory is always present; the real flows manifest is asserted
  // only while that package exists (absent in the removal tree / after relocation).
  // See change: externalize-flows-and-subagents (D7, task 5.4).
  const flowsManifest = path.resolve(import.meta.dirname, "../../../flows-plugin/package.json");
  const manifests: Array<[string, string, string[]]> = [
    ["the fixture manifest", path.resolve(import.meta.dirname, "../test-support/fixture-plugin/package.json"), ["fixture-event", "fixture-run-close"]],
    ...(fs.existsSync(flowsManifest) ? [["the real flows manifest", flowsManifest, ["flow-event", "flow-run-close"]] as [string, string, string[]]] : []),
  ];
  it.each(manifests)("%s declares its replay entry types", (_label, file, expected) => {
    const pkg = JSON.parse(fs.readFileSync(file, "utf8"));
    const m = validateManifest(pkg["pi-dashboard-plugin"]);
    expect(m.replayEntryTypes).toEqual(expected);
  });

  it("an enabled plugin contributes its types to the replay set", () => {
    const sets = setFor({ ...base, id: "flows", replayEntryTypes: ["flow-event"] }, true);
    expect(sets.replay).toContain("flow-event");
    expect(sets.hidden).toContain("flow-event");
  });

  it("a disabled plugin contributes nothing to replay, but its types stay hidden", () => {
    const sets = setFor({ ...base, id: "flows", replayEntryTypes: ["flow-event"] }, false);
    expect(sets.replay).not.toContain("flow-event");
    expect(sets.hidden).toContain("flow-event");
  });

  it.each([
    ["a string value", "flow-event"],
    ["an array with a non-string", [1, "ok-type"]],
    ["an object", { a: 1 }],
    ["an entry with whitespace", ["a b"]],
  ])("%s contributes nothing and does not throw (G6)", (_label, value) => {
    expect(() => validateManifest({ ...base, replayEntryTypes: value })).not.toThrow();
    const sets = setFor({ ...base, replayEntryTypes: value }, true);
    expect(sets).toEqual({ replay: [], hidden: [] });
  });

  it("absent field leaves the manifest without replayEntryTypes", () => {
    expect(validateManifest(base).replayEntryTypes).toBeUndefined();
  });

  // test-plan #E32 — add-btw-side-thread: `dashboard.*` is core-reserved.
  it.each([["dashboard.btw"], ["dashboard.x"]])("E32: a manifest declaring %s is rejected", (type) => {
    expect(() => validateManifest({ ...base, replayEntryTypes: [type] })).toThrow(ManifestValidationError);
    expect(() => validateManifest({ ...base, replayEntryTypes: ["flow-event", type] })).toThrow(/core-reserved/);
  });

  it("E32: the validator's reserved prefix matches the shared definition", () => {
    for (const t of ["dashboard.btw", "dashboard.x", "dashboard."]) expect(isCoreReservedEntryType(t)).toBe(true);
    expect(isCoreReservedEntryType("flow-event")).toBe(false);
    expect(() => validateManifest({ ...base, replayEntryTypes: ["dashboard.btw"] })).toThrow(/core-reserved/);
  });

  it("E32: an ordinary type is still accepted", () => {
    expect(validateManifest({ ...base, replayEntryTypes: ["flow-event"] }).replayEntryTypes).toEqual(["flow-event"]);
  });
});
