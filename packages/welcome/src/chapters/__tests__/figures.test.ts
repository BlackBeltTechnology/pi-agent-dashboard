/**
 * @structural-pin figure ids are declared in chapter `.tsx` source (`<Figure id=…>`); only the source text can be checked against the shot manifest and specimen registry
 */
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { pluginGateId, SHOT_IDS, SHOT_MANIFEST_VERSION, SHOTS, tour } from "../../../capture/shots.manifest";
import { fallbackToShot, SPECIMENS } from "../../specimens";
import { SESSION_CARD_STATES } from "../chat";
import { INIT_QUESTIONS } from "../first-project";
import { KB_ROW_STATES } from "../kb-dox";

const dir = path.resolve(__dirname, "..");
const chapterFiles = readdirSync(dir).filter((f) => f.endsWith(".tsx") && f !== "kit.tsx");
const source = chapterFiles.map((f) => readFileSync(path.join(dir, f), "utf8")).join("\n");

const shotIds = [...source.matchAll(/<Shot\s+id="([^"]+)"/g)].map((m) => m[1] as string);
const literalSpecimens = [...source.matchAll(/<Specimen\s+of="([^"]+)"\s+fixture="([^"]+)"/g)].map((m) => [m[1], m[2]] as const);

describe("figures used by chapters", () => {
  it("finds the figures (guards the scan itself)", () => {
    expect(shotIds.length).toBeGreaterThanOrEqual(12);
    expect(literalSpecimens.length).toBeGreaterThanOrEqual(3);
  });

  it("every <Shot id> is declared in the shot manifest", () => {
    for (const id of shotIds) expect(SHOT_IDS, id).toContain(id);
  });

  it("every fallbackToShot figure has a manifest entry", () => {
    for (const f of fallbackToShot) expect(SHOT_IDS, f.id).toContain(f.shot);
  });

  it("every <Specimen of fixture> exists in the specimen registry", () => {
    const dynamic: (readonly [string, string])[] = [
      ...INIT_QUESTIONS.flatMap((q) => (q.specimen ? ([["ask-user", q.specimen]] as const) : [])),
      ...KB_ROW_STATES.map((s) => ["kb-row", s] as const),
      ...SESSION_CARD_STATES.map((s) => ["session-card", s] as const),
    ];
    for (const [of, fixture] of [...literalSpecimens, ...dynamic]) {
      expect(Object.keys(SPECIMENS), of).toContain(of);
      expect(Object.keys(SPECIMENS[of as string]?.fixtures ?? {}), `${of}/${fixture}`).toContain(fixture);
    }
  });
});

describe("plugin-gated shots", () => {
  const gated = SHOTS.filter((s) => s.plugin);

  it("finds the gated shots (guards the scan itself)", () => {
    expect(gated.map(pluginGateId).sort()).toEqual(["automation", "flows", "goal"]);
  });

  it("every shot that requires a plugin is rendered as <PluginGate id><Figure><Shot/></Figure></PluginGate> of that plugin", () => {
    for (const s of gated) {
      const re = new RegExp(`<PluginGate\\s+id="${pluginGateId(s)}">\\s*<Figure[^>]*>\\s*<Shot\\s+id="${s.name}"`);
      expect(source, `${s.name} needs <PluginGate id="${pluginGateId(s)}">`).toMatch(re);
    }
  });

  it("no gate wraps a shot of a plugin-less manifest entry", () => {
    for (const s of SHOTS.filter((x) => !x.plugin)) {
      expect(source, s.name).not.toMatch(new RegExp(`<PluginGate[^>]*>\\s*<Figure[^>]*>\\s*<Shot\\s+id="${s.name}"`));
    }
  });
});

describe("shot manifest skeleton", () => {
  it("has unique, file-safe ids", () => {
    expect(new Set(SHOT_IDS).size).toBe(SHOT_IDS.length);
    for (const id of SHOT_IDS) expect(id).toMatch(/^[a-z0-9._-]+$/);
  });

  it("builds tour selectors", () => {
    expect(tour("L-composer")).toBe('[data-tour="L-composer"]');
  });

  it("is a docs-site still target set: one viewport per id, a still spec, a readiness locator, a route", () => {
    for (const s of SHOTS) {
      expect(s.viewports, `${s.name}.viewports`).toHaveLength(1);
      expect(s, `${s.name}.still`).toHaveProperty("still");
      expect(s, `${s.name}.ready`).toHaveProperty("ready");
      expect(s.route.startsWith("/") || s.route.startsWith("{folder:"), `${s.name}.route`).toBe(true);
      expect(s.walk, `${s.name} is a still, not a walk`).toBeUndefined();
    }
  });

  it("carries a version", () => {
    expect(SHOT_MANIFEST_VERSION).toBeGreaterThanOrEqual(1);
  });
});
