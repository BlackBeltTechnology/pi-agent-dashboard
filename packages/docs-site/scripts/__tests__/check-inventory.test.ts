import { describe, expect, it } from "vitest";
// @ts-expect-error — plain ESM script without type declarations
import { checkInventory } from "../check-inventory.mjs";

const target = (name: string, covers?: string[]) => ({
  name,
  kind: "view",
  route: "/",
  ready: { testid: "x" },
  ...(covers ? { covers } : {}),
});

const registry = [
  {
    id: "sessions",
    title: "Sessions",
    category: "sessions",
    specs: ["a"],
    blurb: "b",
    shots: [target("s1", ["route:/session/:id"])],
    children: [
      { id: "child", title: "C", category: "sessions", specs: ["a"], blurb: "b", shots: [target("c1", ["dialog:CoveredDialog"])] },
    ],
  },
];

describe("checkInventory gap report (E20)", () => {
  it("lists the uncovered dialog, the unmapped bullet and the stale key — and nothing else", () => {
    const report = checkInventory({
      inventory: [
        "route:/session/:id", // covered by a top-level target
        "dialog:CoveredDialog", // covered by a nested target
        "dialog:NewThingDialog", // uncovered
        "route:/internal", // excluded
      ],
      registry,
      exclusions: { "route:/internal": "dev only" },
      featuresMap: {
        "see every session live": "sessions", // matches bullet below after normalization
        "an old removed bullet": "sessions", // stale
        "excluded bullet": { exclude: "internal" },
      },
      bulletsMd: [
        "# Title",
        "",
        "- **See Every   Session** LIVE",
        "- Excluded bullet",
        "- A brand new bullet",
        "not a bullet line",
      ].join("\n"),
    });
    expect(report.uncovered).toEqual(["dialog:NewThingDialog"]);
    expect(report.unmappedBullets).toEqual(["a brand new bullet"]);
    expect(report.staleKeys).toEqual(["an old removed bullet"]);
    expect(report.ok).toBe(false);
  });

  it("is ok when everything is covered, excluded or mapped", () => {
    const report = checkInventory({
      inventory: ["route:/session/:id"],
      registry,
      exclusions: {},
      featuresMap: { "one bullet": "sessions" },
      bulletsMd: "- One  **Bullet**\n",
    });
    expect(report).toEqual({ uncovered: [], unmappedBullets: [], staleKeys: [], ok: true });
  });

  it("tolerates targets without a covers field", () => {
    const report = checkInventory({
      inventory: ["dialog:X"],
      registry: [{ id: "f", title: "F", category: "chat", specs: ["a"], blurb: "b", shots: [target("t")] }],
      exclusions: {},
      featuresMap: {},
      bulletsMd: "",
    });
    expect(report.uncovered).toEqual(["dialog:X"]);
  });
});
