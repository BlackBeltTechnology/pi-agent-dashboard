/**
 * @structural-pin figure ids are declared in chapter `.tsx` source (`<Figure id=…>`); only the source text can be checked against the shot manifest and specimen registry
 */
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { SHOT_IDS, SHOT_MANIFEST_VERSION, SHOTS, tour } from "../../../capture/shots.manifest";
import { fallbackToShot, SPECIMENS } from "../../specimens";
import { TOUR_ANCHORS } from "../../tour-anchors";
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
  const gated = SHOTS.filter((s) => s.requires);

  it("finds the gated shots (guards the scan itself)", () => {
    expect(gated.map((s) => s.requires).sort()).toEqual(["automation", "flows", "goal"]);
  });

  it("every shot that requires a plugin is rendered as <PluginGate id><Figure><Shot/></Figure></PluginGate> of that plugin", () => {
    for (const s of gated) {
      const re = new RegExp(`<PluginGate\\s+id="${s.requires}">\\s*<Figure[^>]*>\\s*<Shot\\s+id="${s.id}"`);
      expect(source, `${s.id} needs <PluginGate id="${s.requires}">`).toMatch(re);
    }
  });

  it("no gate wraps a shot of a plugin-less manifest entry", () => {
    for (const s of SHOTS.filter((x) => !x.requires)) {
      expect(source, s.id).not.toMatch(new RegExp(`<PluginGate[^>]*>\\s*<Figure[^>]*>\\s*<Shot\\s+id="${s.id}"`));
    }
  });
});

describe("shot manifest skeleton", () => {
  it("has unique, file-safe ids", () => {
    expect(new Set(SHOT_IDS).size).toBe(SHOT_IDS.length);
    for (const id of SHOT_IDS) expect(id).toMatch(/^[a-z0-9._-]+$/);
  });

  it("only references declared tour anchors", () => {
    for (const s of SHOTS) {
      expect(TOUR_ANCHORS, `${s.id} anchor`).toContain(s.anchor);
      if (s.crop) expect(TOUR_ANCHORS, `${s.id} crop`).toContain(s.crop);
    }
    expect(tour("L-composer")).toBe('[data-tour="L-composer"]');
  });

  it("carries a version and every field of design D8", () => {
    expect(SHOT_MANIFEST_VERSION).toBeGreaterThanOrEqual(1);
    for (const s of SHOTS) {
      for (const key of ["id", "route", "viewport", "setup", "anchor", "mask", "mock"]) expect(s, `${s.id}.${key}`).toHaveProperty(key);
      expect(s.route.startsWith("/")).toBe(true);
    }
  });
});
