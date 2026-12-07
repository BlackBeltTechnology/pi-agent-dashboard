/**
 * Manifest validation for the codegraph-plugin `pi-dashboard-plugin` block (task 5.5): the four claims, the two lazy
 * `module` claims (kept out of the cold chunk), and the kb-independence of the package manifest.
 * See change: add-codegraph-code-plane.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import url from "node:url";
import { describe, expect, it } from "vitest";
import { validateManifest } from "../../../dashboard-plugin-runtime/src/manifest-validator.js";

const here = path.dirname(url.fileURLToPath(import.meta.url));
const pkg = JSON.parse(readFileSync(path.resolve(here, "..", "..", "package.json"), "utf-8")) as Record<string, unknown>;
const manifest = pkg["pi-dashboard-plugin"] as Record<string, unknown> | undefined;

describe("codegraph-plugin manifest", () => {
  it("has a pi-dashboard-plugin block that validates against the loader's validator", () => {
    expect(manifest).toBeDefined();
    expect(() => validateManifest(manifest, "codegraph")).not.toThrow();
  });

  it("plugin id is `codegraph` with client + server entries and an i18n catalog", () => {
    const v = validateManifest(manifest, "codegraph");
    expect(v.id).toBe("codegraph");
    expect(v.server).toBeTruthy();
    expect(v.client).toBeTruthy();
    expect(manifest?.i18nCatalog).toBe("catalog");
  });

  it("declares the folder row (sidebar + worktree card), the folder dialog route and the GLOBAL settings section", () => {
    const v = validateManifest(manifest, "codegraph");
    expect(v.claims.map((c) => c.slot).sort()).toEqual(["settings-section", "shell-overlay-route", "sidebar-folder-section", "worktree-card-section"]);
    const dialog = v.claims.find((c) => c.slot === "shell-overlay-route") as { path?: string; component: string; module?: string };
    expect(dialog.path).toBe("/folder/:encodedCwd/codegraph");
    expect(dialog.component).toBe("CodegraphFolderClaim");
    // The worktree card reuses the sidebar component (one component, two placements).
    expect(v.claims.find((c) => c.slot === "sidebar-folder-section")?.component).toBe("CodegraphFolderSection");
    expect(v.claims.find((c) => c.slot === "worktree-card-section")?.component).toBe("CodegraphFolderSection");
    const settings = v.claims.find((c) => c.slot === "settings-section") as { component: string; module?: string; tab?: string };
    expect(settings.component).toBe("CodegraphSettingsClaim");
    // `tab` is inert for settings-section claims (only the plugin page renders them): do not copy the legacy value.
    expect(settings.tab).toBeUndefined();
  });

  it("the dialog and the settings section are lazy `module` claims (kept out of the cold index chunk)", () => {
    const claims = (manifest?.claims ?? []) as Array<{ slot: string; module?: string }>;
    expect(claims.find((c) => c.slot === "shell-overlay-route")?.module).toBe("./src/client/CodegraphFolderClaim.tsx");
    expect(claims.find((c) => c.slot === "settings-section")?.module).toBe("./src/client/CodegraphSettingsClaim.tsx");
    // the eager row is NOT lazy
    expect(claims.find((c) => c.slot === "sidebar-folder-section")?.module).toBeUndefined();
  });

  it("is public, depends on the driver, and never on a kb package", () => {
    expect(pkg.private).not.toBe(true);
    expect((pkg.publishConfig as { access?: string }).access).toBe("public");
    const deps = { ...(pkg.dependencies as Record<string, string>), ...(pkg.devDependencies as Record<string, string>) };
    expect(deps["@blackbelt-technology/pi-dashboard-codegraph-driver"]).toBeTruthy();
    expect(Object.keys(deps).filter((d) => /pi-dashboard-kb/.test(d))).toEqual([]);
  });
});
