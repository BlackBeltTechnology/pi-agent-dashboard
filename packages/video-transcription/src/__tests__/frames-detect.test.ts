import { describe, expect, it } from "vitest";
import { type Box, detectMeet, detectTeams, recogniseApp } from "../frames-detect.js";
import { box, COLUMN, GRID, meetFrame, teamsFrame } from "./frames-fixtures.js";

function near(actual: Box, expected: Box, px = 3): void {
  for (const k of ["x0", "y0", "x1", "y1"] as const) {
    expect(Math.abs(actual[k] - expected[k]), k).toBeLessThanOrEqual(px);
  }
}
const grid = (lit: number, boxes = GRID) => boxes.map((b, i) => ({ box: b, label: `P${i}`, lit: i === lit }));

describe("Teams detector", () => {
  it("E1 reports exactly the outlined tile", () => {
    const lit = detectTeams(teamsFrame(grid(2)));
    expect(lit).toHaveLength(1);
    near(lit[0], GRID[2]);
  });

  it("E2 reports a tile whose bottom border lies below the frame", () => {
    const cut = [box(30, 33, 610, 341), box(30, 378, 610, 346)];
    const lit = detectTeams(teamsFrame(grid(1, cut)));
    expect(lit).toHaveLength(1);
    near(lit[0], { ...cut[1], y1: 720 });
  });

  it("E3 does the same in a 1280x800 frame", () => {
    const cut = [box(30, 33, 610, 381), box(30, 418, 610, 386)];
    const lit = detectTeams(teamsFrame(grid(1, cut), 800));
    expect(lit).toHaveLength(1);
    near(lit[0], { ...cut[1], y1: 800 });
  });

  it("reports two touching outlined tiles as two, never as one", () => {
    const specs = grid(0).map((t, i) => ({ ...t, lit: i < 2 }));
    specs[1].box = box(640, 33, 610, 341);
    expect(detectTeams(teamsFrame(specs))).toHaveLength(2);
  });
});

describe("Meet detector", () => {
  const share = box(10, 60, 920, 560);

  it("E4 reports the ringed tile, not the shared screen", () => {
    const lit = detectMeet(meetFrame(grid(1, COLUMN), share));
    expect(lit).toHaveLength(1);
    near(lit[0], COLUMN[1], 6);
  });

  it("E5 ignores the sound-wave icon", () => {
    const specs = grid(1, COLUMN).map((t, i) => ({ ...t, wave: i === 0 }));
    const lit = detectMeet(meetFrame(specs));
    expect(lit).toHaveLength(1);
    near(lit[0], COLUMN[1], 6);
  });

  it("E6 reports a single ringed tile", () => {
    const only = [box(440, 200, 400, 225)];
    expect(detectMeet(meetFrame(grid(0, only)))).toHaveLength(1);
  });
});

describe("no highlight, app recognition, speed", () => {
  it("E7 reports nothing without a highlight", () => {
    expect(detectMeet(meetFrame(grid(-1, COLUMN)))).toEqual([]);
    expect(detectTeams(teamsFrame(grid(-1)))).toEqual([]);
  });

  it("E8 needs three frames and a threefold lead", () => {
    expect(recogniseApp({ teams: 3, meet: 1 })).toBe("teams");
    expect(() => recogniseApp({ teams: 3, meet: 2 })).toThrow(/--app/);
    expect(() => recogniseApp({ teams: 2, meet: 0 })).toThrow(/--app/);
  });

  it("the detectors do not fire on the other app", () => {
    expect(detectTeams(meetFrame(grid(1, COLUMN)))).toEqual([]);
    expect(detectMeet(teamsFrame(grid(2)))).toEqual([]);
  });

  it("P1 handles 40 frames per app in under 5 s", () => {
    const teams = teamsFrame(grid(2));
    const meet = meetFrame(grid(1, COLUMN), box(10, 60, 920, 560));
    for (const [detect, frame] of [[detectTeams, teams], [detectMeet, meet]] as const) {
      const t0 = performance.now();
      for (let i = 0; i < 40; i++) detect(frame);
      expect(performance.now() - t0).toBeLessThan(5000);
    }
  });
});
