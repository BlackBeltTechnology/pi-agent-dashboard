import { expect, it } from "vitest";
import { detectMeet, detectTeams } from "../frames-detect.js";
import { box, COLUMN, GRID, meetFrame, teamsFrame } from "./frames-fixtures.js";

// Runs only in the budget lane: `npm run test:budget`.
it("P1 handles 40 frames per app in under 5 s", () => {
  const teams = teamsFrame(GRID.map((b, i) => ({ box: b, lit: i === 2 })));
  const meet = meetFrame(COLUMN.map((b, i) => ({ box: b, lit: i === 1 })), box(10, 60, 920, 560));
  for (const [detect, frame] of [[detectTeams, teams], [detectMeet, meet]] as const) {
    const start = performance.now();
    for (let i = 0; i < 40; i++) expect(detect(frame)).toHaveLength(1);
    expect(performance.now() - start).toBeLessThan(5000);
  }
});
