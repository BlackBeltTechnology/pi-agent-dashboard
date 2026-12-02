/**
 * Manifest `eventGroups`: structural, lenient normalisation (a malformed value
 * contributes nothing and never throws — pattern bounds are enforced where the
 * groups are merged), plus the real flows / subagents manifests.
 * See change: externalize-flows-and-subagents (D4; test-plan E7, E11).
 */
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { validateManifest } from "../manifest-validator.js";

const base = { id: "x", displayName: "X", claims: [] };
// The real flows / subagents manifests are asserted only while those packages exist (absent in the removal tree).
// See change: externalize-flows-and-subagents (task 5.4).
const hasPackage = (pkg: string) => fs.existsSync(path.resolve(import.meta.dirname, `../../../${pkg}/package.json`));
const realManifest = (pkg: string) =>
  validateManifest(
    JSON.parse(fs.readFileSync(path.resolve(import.meta.dirname, `../../../${pkg}/package.json`), "utf8"))["pi-dashboard-plugin"],
  );

describe("manifest eventGroups", () => {
  it("keeps well-formed groups", () => {
    const m = validateManifest({ ...base, eventGroups: [{ id: "g", label: "G", pattern: "^g:", default: false }] });
    expect(m.eventGroups).toEqual([{ id: "g", label: "G", pattern: "^g:", default: false }]);
  });

  it("a non-array value contributes nothing and does not throw", () => {
    expect(validateManifest({ ...base, eventGroups: "nope" }).eventGroups).toBeUndefined();
    expect(validateManifest({ ...base, eventGroups: { id: "g" } }).eventGroups).toBeUndefined();
  });

  it("drops malformed entries but keeps their siblings (patterns are bounded at merge time)", () => {
    const m = validateManifest({
      ...base,
      eventGroups: [null, 7, { id: 1, pattern: "x" }, { id: "nopattern" }, { id: "ok", label: "Ok", pattern: "(", default: true }],
    });
    expect(m.eventGroups).toEqual([{ id: "ok", label: "Ok", pattern: "(", default: true }]);
  });

  it.skipIf(!hasPackage("subagents-plugin"))("the real subagents manifest declares subagents (visible) and diagnostics (hidden)", () => {
    const groups = realManifest("subagents-plugin").eventGroups ?? [];
    expect(groups.find((g) => g.id === "subagents")).toMatchObject({ pattern: "^subagents:|^subagent-notification$", default: true });
    expect(groups.find((g) => g.id === "diagnostics")).toMatchObject({ pattern: "^subagent-admission-refused$", default: false });
  });

  it.skipIf(!hasPackage("flows-plugin"))("the real flows manifest declares the flows help group", () => {
    const groups = realManifest("flows-plugin").eventGroups ?? [];
    expect(groups.find((g) => g.id === "flows")).toMatchObject({ pattern: "^pi-flows-help$", default: true });
  });
});
