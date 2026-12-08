/**
 * Pure settings-nav promotion resolver.
 * See change: promote-model-roles-settings (test-plan #E12–#E16, #X1; task 3.1).
 */
import { describe, expect, it } from "vitest";
import {
  foldSettingsLabel,
  type PromotionRow,
  RESERVED_SETTINGS_LABELS,
  resolveSettingsPlacements,
  resolveSettingsPromotions,
} from "../settings-promotions.js";

type Nav = { group: string; label: string; description?: string; order?: number };

function row(id: string, firstParty: boolean | undefined, ...navs: Array<Nav | undefined>): PromotionRow {
  return {
    id,
    ...(firstParty === undefined ? {} : { firstParty }),
    claims: navs.map((nav) => ({ slot: "settings-section", ...(nav ? { nav } : {}) })),
  };
}

describe("RESERVED_SETTINGS_LABELS (task 3.1)", () => {
  it("holds built-in page + group labels in en, hu and zh-CN, folded", () => {
    for (const label of ["providers", "dashboard", "models", "security", "plugins", "general"]) {
      expect(RESERVED_SETTINGS_LABELS.has(label)).toBe(true);
    }
    expect(RESERVED_SETTINGS_LABELS.has(foldSettingsLabel("Szolgáltatók"))).toBe(true);
    expect(RESERVED_SETTINGS_LABELS.has(foldSettingsLabel("提供商"))).toBe(true);
    expect(RESERVED_SETTINGS_LABELS.has(foldSettingsLabel("Modellek"))).toBe(true);
    expect(RESERVED_SETTINGS_LABELS.has("model roles")).toBe(false);
  });
});

// See change: addons-hub-declutter (test-plan E16)
describe("RESERVED_SETTINGS_LABELS — Add-ons rename", () => {
  it("E16: reserves the folded Add-ons label in every shipped locale", () => {
    expect(RESERVED_SETTINGS_LABELS.has("add-ons")).toBe(true);
    expect(RESERVED_SETTINGS_LABELS.has(foldSettingsLabel("Kiegészítők"))).toBe(true);
    expect(RESERVED_SETTINGS_LABELS.has(foldSettingsLabel("附加组件"))).toBe(true);
  });

  it("E16: a promoted plugin labelled Add-ons is rejected; Resources › Extensions stays reserved", () => {
    const map = resolveSettingsPromotions([row("x", true, { group: "models", label: "Add-ons" })], RESERVED_SETTINGS_LABELS);
    expect(map.size).toBe(0);
    expect(RESERVED_SETTINGS_LABELS.has("extensions")).toBe(true);
  });

  it("the retired Packages page label is no longer reserved", () => {
    expect(RESERVED_SETTINGS_LABELS.has("packages")).toBe(false);
  });
});

describe("resolveSettingsPromotions", () => {
  it("E12: only firstParty + allowlisted group + non-reserved label is promoted", () => {
    const rows: PromotionRow[] = [];
    for (const fp of [true, false]) {
      for (const group of ["models", "dashboard", "future-group"]) {
        for (const label of ["Model roles", "Security"]) {
          rows.push(row(`${fp}-${group}-${label}`, fp, { group, label }));
        }
      }
    }
    const map = resolveSettingsPromotions(rows, RESERVED_SETTINGS_LABELS);
    expect([...map.keys()]).toEqual(["true-models-Model roles"]);
  });

  it("resources is allowlisted: first-party promoted, third-party and reserved labels ignored (add-skill-atlas-screen #E25)", () => {
    const map = resolveSettingsPromotions(
      [
        row("skill-atlas", true, { group: "resources", label: "Skill Atlas" }),
        row("acme-atlas", false, { group: "resources", label: "Acme Atlas" }),
        row("dup-skills", true, { group: "resources", label: " Skills " }),
      ],
      RESERVED_SETTINGS_LABELS,
    );
    expect([...map.keys()]).toEqual(["skill-atlas"]);
    expect(map.get("skill-atlas")).toMatchObject({ group: "resources", label: "Skill Atlas" });
  });

  it("E13: reserved labels (all locales, NFKC, trim, case) are ignored, locale-independent", () => {
    const rows = [" providers ", "Dashboard", "Models", "Szolgáltatók", "提供商", "Ｐroviders"].map(
      (label, i) => row(`p${i}`, true, { group: "models", label }),
    );
    const a = resolveSettingsPromotions(rows, RESERVED_SETTINGS_LABELS);
    const b = resolveSettingsPromotions(rows, RESERVED_SETTINGS_LABELS);
    expect(a.size).toBe(0);
    expect([...b.entries()]).toEqual([...a.entries()]);
  });

  it("E14: the first ELIGIBLE hint wins", () => {
    const map = resolveSettingsPromotions(
      [
        row(
          "roles",
          true,
          { group: "dashboard", label: "Foo" },
          { group: "models", label: "Model roles" },
          { group: "models", label: "Other" },
        ),
      ],
      RESERVED_SETTINGS_LABELS,
    );
    expect(map.size).toBe(1);
    expect(map.get("roles")?.label).toBe("Model roles");
  });

  it("E15: duplicate labels resolve by order then id; display order is order, label, id", () => {
    const map = resolveSettingsPromotions(
      [
        row("b", true, { group: "models", label: "Budget", order: 1000 }),
        row("a", true, { group: "models", label: "Budget", order: 1000 }),
        row("c", true, { group: "models", label: "Alpha" }),
        row("d", true, { group: "models", label: "Zed", order: 1 }),
      ],
      RESERVED_SETTINGS_LABELS,
    );
    expect(map.has("b")).toBe(false);
    expect([...map.keys()]).toEqual(["d", "c", "a"]);
    expect(map.get("a")?.label).toBe("Budget");
  });

  it("E16: a disabled plugin is still promoted (manifest claims, not enabled state)", () => {
    const r = { ...row("roles", true, { group: "models", label: "Model roles" }), status: { enabled: false } };
    expect(resolveSettingsPromotions([r], RESERVED_SETTINGS_LABELS).has("roles")).toBe(true);
  });

  it("X1: rows from an older server (no firstParty, no nav) yield no promotion", () => {
    expect(resolveSettingsPromotions([row("roles", undefined, undefined)], RESERVED_SETTINGS_LABELS).size).toBe(0);
    expect(
      resolveSettingsPromotions(
        [row("roles", undefined, { group: "models", label: "Model roles" })],
        RESERVED_SETTINGS_LABELS,
      ).size,
    ).toBe(0);
  });

  it("carries group, description and default order onto the promotion", () => {
    const p = resolveSettingsPromotions(
      [row("roles", true, { group: "models", label: "Model roles", description: "Pick." })],
      RESERVED_SETTINGS_LABELS,
    ).get("roles");
    expect(p).toEqual({ pluginId: "roles", group: "models", label: "Model roles", description: "Pick.", order: 1000 });
  });

  it("ignores nav on non-settings-section claims", () => {
    const r: PromotionRow = {
      id: "x",
      firstParty: true,
      claims: [{ slot: "session-card-badge", nav: { group: "models", label: "X" } }],
    };
    expect(resolveSettingsPromotions([r], RESERVED_SETTINGS_LABELS).size).toBe(0);
  });
});

describe("resolveSettingsPlacements (settings-plugin-page-placement-seam)", () => {
  type Claim = PromotionRow["claims"][number];
  const r = (id: string, firstParty: boolean | undefined, ...claims: Claim[]): PromotionRow => ({ id, ...(firstParty === undefined ? {} : { firstParty }), claims });
  const embed = (page: string, title: string, order?: number): Claim => ({ slot: "settings-section", placement: { kind: "embed", page, title, ...(order === undefined ? {} : { order }) } });
  const rail = (group: string, label: string): Claim => ({ slot: "settings-section", placement: { kind: "rail", group, label } });

  it("PL1: no placement = addons; rail and embed are honoured for first-party + allowlisted targets", () => {
    const res = resolveSettingsPlacements(
      [
        r("flows", true, { slot: "settings-section" }),
        r("roles", true, embed("default-model", "Roles", 20)),
        r("skill-atlas", true, embed("library", "Skill Atlas")),
        r("budget", true, rail("models", "Budget")),
      ],
      RESERVED_SETTINGS_LABELS,
    );
    expect([...res.addons]).toEqual(["flows"]);
    expect(res.embed.get("default-model")?.map((e) => e.pluginId)).toEqual(["roles"]);
    expect(res.embed.get("library")?.map((e) => [e.pluginId, e.title])).toEqual([["skill-atlas", "Skill Atlas"]]);
    expect([...res.rail.keys()]).toEqual(["budget"]);
    expect(res.embedOf("roles")).toEqual({ pluginId: "roles", page: "default-model", title: "Roles", order: 20 });
  });

  it("PL2: third-party or non-allowlisted embeds fall back to addons", () => {
    const res = resolveSettingsPlacements(
      [r("acme", false, embed("default-model", "X")), r("srv", true, embed("server", "X")), r("old", undefined, embed("library", "X"))],
      RESERVED_SETTINGS_LABELS,
    );
    expect(res.embed.size).toBe(0);
    expect([...res.addons].sort()).toEqual(["acme", "old", "srv"]);
  });

  it("PL3: embeds on one page sort by order then id; the first eligible claim per plugin wins", () => {
    const res = resolveSettingsPlacements(
      [r("b", true, embed("default-model", "B")), r("a", true, embed("default-model", "A")), r("c", true, embed("server", "C"), embed("default-model", "C", 5))],
      RESERVED_SETTINGS_LABELS,
    );
    expect(res.embed.get("default-model")?.map((e) => e.pluginId)).toEqual(["c", "a", "b"]);
  });

  it("PL4: a nav hint without placement is read as rail (older server)", () => {
    const res = resolveSettingsPlacements([r("budget", true, { slot: "settings-section", nav: { group: "models", label: "Budget" } })], RESERVED_SETTINGS_LABELS);
    expect(res.rail.get("budget")?.label).toBe("Budget");
    expect(res.addons.size).toBe(0);
  });

  it("PL5: an addons placement wins over a nav hint on the same claim", () => {
    const res = resolveSettingsPlacements(
      [r("x", true, { slot: "settings-section", nav: { group: "models", label: "X" }, placement: { kind: "addons" } })],
      RESERVED_SETTINGS_LABELS,
    );
    expect([...res.addons]).toEqual(["x"]);
    expect(res.rail.size).toBe(0);
  });
});
