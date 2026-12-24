import { describe, expect, it } from "vitest";
import { type CueFrames, countFrames, judgeCues } from "../frames-evidence.js";
import type { Cue } from "../srt-parse.js";
import { cue } from "./frames-fixtures.js";

const ANNA = new Map([["A", "Anna"]]);
const seen = (total: number, letters: Record<string, number>): CueFrames => ({ total, letters });
const judgeMeet = (frames: CueFrames, names = ANNA) => judgeCues("meet", [cue(0, 5, "Speaker 1")], [frames], names)[0];

/** Cues laid end to end; `who` has every frame of its cue. */
function teams(parts: { speaker: number; seconds: number; who?: string }[]) {
  let t = 0;
  const cues: Cue[] = [];
  const frames: CueFrames[] = [];
  for (const p of parts) {
    cues.push(cue(t, t + p.seconds, `Speaker ${p.speaker}`));
    frames.push(seen(10, p.who ? { [p.who]: 10 } : {}));
    t += p.seconds;
  }
  return { cues, frames };
}
const names = new Map([["A", "Anna"], ["B", "Bob"]]);
const judge = (app: "teams" | "meet", parts: Parameters<typeof teams>[0]) => {
  const { cues, frames } = teams(parts);
  return judgeCues(app, cues, frames, names);
};

describe("line evidence", () => {
  it("E15 names from 70 %", () => {
    expect([6, 7, 8].map((n) => judgeMeet(seen(10, { A: n })))).toEqual([undefined, "Anna", "Anna"]);
  });

  it("E16 needs two frames", () => {
    expect(judgeMeet(seen(1, { A: 1 }))).toBeUndefined();
    expect(judgeMeet(seen(2, { A: 2 }))).toBe("Anna");
  });

  it("E17 owns the frames from 0.8 s after its start to 0.8 s after its end", () => {
    // Half-second frames from 10.0 s: only 11.0 and 12.5 are lit, then only 10.5 and 13.0.
    const lit = (...at: number[]) => Array.from({ length: 10 }, (_, i) => (at.includes(10 + i / 2) ? "A" : null));
    const line = [cue(10, 12, "Speaker 1")];
    expect(countFrames(line, 10, lit(11, 12.5))).toEqual([seen(4, { A: 2 })]);
    expect(countFrames(line, 10, lit(10.5, 13))).toEqual([seen(4, {})]);
  });

  it("E18 counts frames without a highlight", () => {
    const [frames] = countFrames([cue(0, 5, "Speaker 1")], 0.8, ["A", "A", ...Array(8).fill(null)]);
    expect(frames).toEqual(seen(10, { A: 2 }));
    expect(judgeMeet(frames)).toBeUndefined();
  });

  it("E19 counts a frame with two highlights for nobody", () => {
    // The scan reports such a frame as null; see the two-tile case in frames-cli.
    expect(judgeMeet(seen(10, {}))).toBeUndefined();
  });

  it("E20 adds up letters with the same name", () => {
    expect(judgeMeet(seen(10, { A: 4, C: 4 }), new Map([["A", "Anna"], ["C", "Anna"]]))).toBe("Anna");
  });
});

it("never uses an unnamed letter as a name", () => {
  const names = new Map([["A", "letter:B"]]);
  expect(judgeMeet(seen(10, { B: 10 }), names)).toBeUndefined();
});

describe("Teams check", () => {
  it("E21 needs half of the speaker's talking time", () => {
    expect(judge("teams", [{ speaker: 1, seconds: 49, who: "A" }, { speaker: 1, seconds: 51 }])).toEqual([undefined, undefined]);
    expect(judge("teams", [{ speaker: 1, seconds: 50, who: "A" }, { speaker: 1, seconds: 50 }])).toEqual(["Anna", undefined]);
  });

  it("E22 needs three times the seconds of any other speaker", () => {
    const parts = (n: number) => [
      { speaker: 1, seconds: 90, who: "A" },
      { speaker: 1, seconds: 10 },
      { speaker: 2, seconds: n, who: "A" },
      { speaker: 2, seconds: 40 - n },
    ];
    expect(judge("teams", parts(31))).toEqual([undefined, undefined, undefined, undefined]);
    expect(judge("teams", parts(30))).toEqual(["Anna", undefined, undefined, undefined]);
  });

  it("E23 lets a speaker that fails the check still block the other", () => {
    expect(
      judge("teams", [
        { speaker: 1, seconds: 45, who: "A" },
        { speaker: 1, seconds: 55 },
        { speaker: 2, seconds: 20, who: "A" },
        { speaker: 2, seconds: 10 },
      ]),
    ).toEqual([undefined, undefined, undefined, undefined]);
  });

  it("E24 names a merged speaker by line in Meet, and only the dominant person in Teams", () => {
    const parts = [{ speaker: 1, seconds: 60, who: "A" }, { speaker: 1, seconds: 40, who: "B" }];
    expect(judge("meet", parts)).toEqual(["Anna", "Bob"]);
    expect(judge("teams", parts)).toEqual(["Anna", undefined]);
  });

  it("never names a line without a speaker label", () => {
    expect(judgeCues("meet", [cue(0, 5)], [seen(10, { A: 10 })], ANNA)).toEqual([undefined]);
  });
});
