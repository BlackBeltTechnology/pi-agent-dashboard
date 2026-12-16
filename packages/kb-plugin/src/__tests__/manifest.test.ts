/**
 * Manifest validation for the kb-plugin `pi-dashboard-plugin` block.
 * Covers task 0.1 (registers with valid claims) + 3.4 (claim in manifest).
 * See change: add-kb-folder-slot.
 */

import { readFileSync } from "node:fs";
import path from "node:path";
import url from "node:url";
import { describe, expect, it } from "vitest";
import { validateManifest } from "../../../dashboard-plugin-runtime/src/manifest-validator.js";

const here = path.dirname(url.fileURLToPath(import.meta.url));
const pkgPath = path.resolve(here, "..", "..", "package.json");

describe("kb-plugin manifest", () => {
  const pkg = JSON.parse(readFileSync(pkgPath, "utf-8")) as Record<string, unknown>;
  const manifest = pkg["pi-dashboard-plugin"] as Record<string, unknown> | undefined;

  it("has a pi-dashboard-plugin block", () => {
    expect(manifest).toBeDefined();
  });

  it("validates against the loader's validator", () => {
    expect(() => validateManifest(manifest, "kb")).not.toThrow();
  });

  it("plugin id is `kb` with client + server entries", () => {
    const v = validateManifest(manifest, "kb");
    expect(v.id).toBe("kb");
    expect(v.server).toBeTruthy();
    expect(v.client).toBeTruthy();
  });

  it("declares the folder-section + worktree-card-section + KB overlay-redirect + folder-settings-page claims", () => {
    const v = validateManifest(manifest, "kb");
    expect(v.claims.map((c) => c.slot).sort()).toEqual([
      "folder-settings-page",
      "shell-overlay-route",
      "sidebar-folder-section",
      "tool-renderer",
      "worktree-card-section",
    ]);
    const overlay = v.claims.find((c) => c.slot === "shell-overlay-route") as { path?: string; component: string };
    expect(overlay.path).toBe("/folder/:encodedCwd/kb");
    expect(overlay.component).toBe("KbSettingsClaim");
    const section = v.claims.find((c) => c.slot === "sidebar-folder-section");
    expect(section?.component).toBe("FolderKbSection");
    // Worktree cards reuse FolderKbSection, scoped to the worktree's own cwd.
    // See change: kb-row-on-worktree-session-card.
    const worktreeSection = v.claims.find((c) => c.slot === "worktree-card-section");
    expect(worktreeSection?.component).toBe("FolderKbSection");
  });

  // See change: redesign-kb-folder-page-and-stale-resolver (design D1): the KB page is a Folder settings page;
  // the overlay claim stays one release as a replace-redirect.
  it("claims the Knowledge base folder-settings-page with a rail badge, and requires host API ^2.11.0", () => {
    const v = validateManifest(manifest, "kb");
    const page = v.claims.find((c) => c.slot === "folder-settings-page") as unknown as Record<string, string>;
    expect(page.component).toBe("KbFolderPage");
    expect(page.badgeComponent).toBe("KbPageBadge");
    expect(page.label).toBe("Knowledge base");
    expect(page.description).toBeTruthy();
    expect(page.icon).toMatch(/^M/);
    expect(manifest?.hostApi).toBe("^2.11.0");
  });

  // See change: decouple-kb-plugin-core-hooks: the KB card switch and the kb_search row presentation live here, not in core.
  it("declares the `kb` card section on the worktree slot and a summary-only kb_search tool claim", () => {
    const v = validateManifest(manifest, "kb");
    expect(v.cardSections).toEqual([{ id: "kb", label: "KB", slot: "worktree-card-section" }]);
    const tool = v.claims.find((c) => c.slot === "tool-renderer") as unknown as Record<string, string>;
    expect(tool).toMatchObject({ toolName: "kb_search", summary: "kbSearchSummary" });
    expect(tool.icon).toMatch(/^M/);
  });
});
