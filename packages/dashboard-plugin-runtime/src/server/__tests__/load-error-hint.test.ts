/**
 * Plugin-load error hint for an unlinked first-party workspace package. See change: codegraph-project-config-wizard (task 6.3).
 */
import { describe, expect, it } from "vitest";
import { explainPluginLoadError } from "../load-error-hint.js";

describe("explainPluginLoadError", () => {
  it("adds the pnpm install hint to the codegraph-driver `Cannot find package` failure, keeping the original text", () => {
    const raw =
      "Cannot find package '@blackbelt-technology/pi-dashboard-codegraph-driver' imported from /repo/packages/codegraph-plugin/src/server/index.ts";
    const out = explainPluginLoadError(raw);
    expect(out.startsWith(raw)).toBe(true);
    expect(out).toContain("@blackbelt-technology/pi-dashboard-codegraph-driver");
    expect(out).toContain("pnpm install");
  });

  it("also covers the `Cannot find module` wording and a subpath import", () => {
    expect(explainPluginLoadError("Cannot find module '@blackbelt-technology/pi-dashboard-shared/route-tiers.js'")).toContain("pnpm install");
  });

  it("leaves every other message untouched (third-party packages, unrelated errors)", () => {
    for (const msg of ["Cannot find package 'yaml' imported from /x.ts", "boom", "Cannot find package '@scope/other'"]) {
      expect(explainPluginLoadError(msg)).toBe(msg);
    }
  });
});
