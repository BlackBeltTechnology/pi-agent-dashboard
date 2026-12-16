/**
 * L1 — the roles manifest places its settings as the Roles section of Models › Default model & roles
 * (`placement: embed`), like any other plugin would; core names no plugin.
 *
 * See changes: promote-model-roles-settings (test-plan #E17), settings-plugin-page-placement-seam.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import url from "node:url";
import { describe, expect, it, vi } from "vitest";
import { validateManifest } from "../../../dashboard-plugin-runtime/src/manifest-validator.js";

const here = path.dirname(url.fileURLToPath(import.meta.url));
const pkg = JSON.parse(readFileSync(path.resolve(here, "..", "..", "package.json"), "utf-8")) as Record<
  string,
  unknown
>;

describe("roles-plugin manifest", () => {
  it("E17: BuiltInRolesSettings claim declares embed on default-model titled Roles, no warning", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      const v = validateManifest(pkg["pi-dashboard-plugin"], "roles");
      const claim = v.claims.find((c) => c.slot === "settings-section" && c.component === "BuiltInRolesSettings");
      expect(claim).toBeDefined();
      expect(claim?.placement).toEqual({ kind: "embed", page: "default-model", title: "Roles" });
      expect(claim?.nav).toBeUndefined();
      expect(warn).not.toHaveBeenCalled();
    } finally {
      warn.mockRestore();
    }
  });

  it("claims the headless RolesFeedListener on shell-headless (always-mounted, no predicate)", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      const v = validateManifest(pkg["pi-dashboard-plugin"], "roles");
      const claim = v.claims.find((c) => c.slot === "shell-headless" && c.component === "RolesFeedListener");
      expect(claim).toBeDefined();
      expect(warn).not.toHaveBeenCalled();
    } finally {
      warn.mockRestore();
    }
  });

  it("is first-party (npm scope) so the host honours the hint", () => {
    expect(String(pkg.name).startsWith("@blackbelt-technology/")).toBe(true);
  });
});
