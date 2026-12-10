/**
 * Manifest of the skill-search-settings-plugin: the library-embed settings-section claim, the activation
 * requirement, manifest-declared route tiers and MCP denylist, and the built-in pinned list staying in
 * step with the context manager's. See change: add-context-manager-skill-search (tasks 9.1, 9.7).
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import url from "node:url";
import { describe, expect, it } from "vitest";
import { DEFAULT_PINNED as CONTEXT_MANAGER_PINNED } from "../../../context-manager/src/config.js";
import { validateManifest } from "../../../dashboard-plugin-runtime/src/manifest-validator.js";
import { DEFAULT_PINNED } from "../shared/skills-settings.js";

const here = path.dirname(url.fileURLToPath(import.meta.url));
const pkg = JSON.parse(readFileSync(path.resolve(here, "..", "..", "package.json"), "utf-8")) as Record<string, unknown>;
const manifest = pkg["pi-dashboard-plugin"];

describe("skill-search-settings-plugin manifest", () => {
  it("validates against the loader's validator", () => {
    expect(() => validateManifest(manifest, "skill-search-settings")).not.toThrow();
  });

  it("claims a settings-section embedded in the Library page", () => {
    const v = validateManifest(manifest, "skill-search-settings");
    const claim = v.claims.find((c) => c.slot === "settings-section") as { component: string; module?: string; placement?: { kind: string; page: string; title: string } };
    expect(claim.component).toBe("SkillSearchSettings");
    expect(claim.module).toBe("./src/client/SkillSearchSettings.tsx");
    expect(claim.placement).toEqual({ kind: "embed", page: "library", title: "Skill search" });
  });

  it("requires the context manager pi extension and host API ^2.10.0", () => {
    const v = validateManifest(manifest, "skill-search-settings");
    expect(v.requires?.piExtensions).toEqual(["@blackbelt-technology/pi-dashboard-context-manager"]);
    expect((manifest as { hostApi: string }).hostApi).toBe("^2.10.0");
  });

  it("declares operate tiers for both routes and an MCP denylist for the prefix", () => {
    const m = manifest as { routeTiers: { method: string; path: string; tier: string }[]; mcpDenylist: { pattern: string }[] };
    expect(m.routeTiers.map((r) => `${r.method} ${r.path} ${r.tier}`).sort()).toEqual(["GET /api/plugins/skill-search-settings/config operate", "PUT /api/plugins/skill-search-settings/config operate"]);
    expect(m.mcpDenylist.map((d) => d.pattern)).toEqual(["/api/plugins/skill-search-settings/"]);
  });

  it("keeps the built-in pinned list equal to the context manager's DEFAULT_PINNED", () => {
    expect([...DEFAULT_PINNED]).toEqual([...CONTEXT_MANAGER_PINNED]);
  });
});
