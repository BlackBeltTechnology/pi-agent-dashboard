/**
 * The skill-atlas manifest places its settings section (the atlas summary card with "Open atlas")
 * on Library › Skills through `placement: embed`, like any other plugin; core names no plugin.
 * See change: settings-plugin-page-placement-seam.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import url from "node:url";
import { describe, expect, it, vi } from "vitest";
import { validateManifest } from "../../../dashboard-plugin-runtime/src/manifest-validator.js";

const here = path.dirname(url.fileURLToPath(import.meta.url));
const pkg = JSON.parse(readFileSync(path.resolve(here, "..", "..", "package.json"), "utf-8")) as Record<string, unknown>;

describe("skill-atlas manifest", () => {
  it("SkillAtlasSettings declares embed on library titled Skill Atlas, no warning", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      const v = validateManifest(pkg["pi-dashboard-plugin"], "skill-atlas");
      const claim = v.claims.find((c) => c.slot === "settings-section");
      expect(claim?.component).toBe("SkillAtlasSettings");
      expect(claim?.placement).toEqual({ kind: "embed", page: "library", title: "Skill Atlas" });
      expect(warn).not.toHaveBeenCalled();
    } finally {
      warn.mockRestore();
    }
  });
});
