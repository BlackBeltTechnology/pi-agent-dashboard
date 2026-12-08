/**
 * Manifest validation of `folder-settings-page` claims (test-plan #E29).
 * See change: redesign-kb-folder-page-and-stale-resolver.
 */
import { describe, expect, it } from "vitest";
import { ManifestValidationError, validateManifest } from "../manifest-validator.js";

const claim = (over: Record<string, unknown> = {}) => ({
  slot: "folder-settings-page",
  component: "KbFolderPage",
  label: "Knowledge base",
  ...over,
});
const manifest = (claims: unknown[]) => ({ id: "kb", displayName: "KB", priority: 100, claims });

describe("folder-settings-page claims", () => {
  it("rejects a claim without label, naming the claim", () => {
    const { label: _label, ...noLabel } = claim();
    expect(() => validateManifest(manifest([noLabel]))).toThrow(ManifestValidationError);
    expect(() => validateManifest(manifest([noLabel]))).toThrow(/claims\[0\].*folder-settings-page.*label/);
  });

  it("rejects a blank label", () => {
    expect(() => validateManifest(manifest([claim({ label: "  " })]))).toThrow(/label/);
  });

  it("rejects a claim without component", () => {
    const { component: _component, ...noComponent } = claim();
    expect(() => validateManifest(manifest([noComponent]))).toThrow(/component/);
  });

  it("rejects a second claim in one plugin, naming it", () => {
    expect(() => validateManifest(manifest([claim(), claim({ component: "Other" })]))).toThrow(
      /folder-settings-page.*at most one|one .*folder-settings-page/,
    );
  });

  it("accepts and keeps icon, description and badgeComponent", () => {
    const m = validateManifest(
      manifest([claim({ icon: "M0 0h24v24H0z", description: "Sources and index", badgeComponent: "KbPageBadge" })]),
    );
    expect(m.claims[0]).toMatchObject({
      slot: "folder-settings-page",
      label: "Knowledge base",
      icon: "M0 0h24v24H0z",
      description: "Sources and index",
      badgeComponent: "KbPageBadge",
    });
  });

  it("rejects non-string description / badgeComponent", () => {
    expect(() => validateManifest(manifest([claim({ description: 3 })]))).toThrow(/description/);
    expect(() => validateManifest(manifest([claim({ badgeComponent: "" })]))).toThrow(/badgeComponent/);
  });

  it("does not let other slots declare badgeComponent / description", () => {
    expect(() =>
      validateManifest(manifest([{ slot: "settings-section", component: "S", badgeComponent: "B" }])),
    ).toThrow(/badgeComponent/);
  });
});
