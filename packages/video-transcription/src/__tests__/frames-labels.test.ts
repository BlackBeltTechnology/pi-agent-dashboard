import { describe, expect, it } from "vitest";
import type { Frame } from "../frames-detect.js";
import { LabelGroups } from "../frames-labels.js";
import { MAX_LETTERS, renderPicture } from "../frames-picture.js";
import { distinctNames, GRID, teamsFrame } from "./frames-fixtures.js";

/** Group one highlighted tile per frame; returns the letter of each frame. */
function group(shown: { tile: number; label?: string }[]) {
  const groups = new LabelGroups();
  const cache = new Map<string, Frame>();
  const ids = shown.map(({ tile, label }) => {
    const key = `${tile}|${label}`;
    const frame = cache.get(key) ?? teamsFrame([{ box: GRID[tile], label, lit: true }]);
    cache.set(key, frame);
    return groups.add(frame, GRID[tile]);
  });
  const ranked = groups.ranked();
  const letterOf = new Map(ranked.map((g) => [g.id, g.letter]));
  return { ranked, letters: ids.map((id) => (id === null ? null : letterOf.get(id))) };
}
const times = (n: number, tile: number, label?: string) => Array.from({ length: n }, () => ({ tile, label }));

describe("label grouping", () => {
  it("E11 follows people who change places", () => {
    const shown = Array.from({ length: 20 }, (_, i) => {
      const anna = i % 2 === 0;
      return { tile: anna === i < 10 ? 0 : 1, label: anna ? "ANNA" : "JOHN" };
    });
    const { ranked, letters } = group(shown);
    expect(ranked).toHaveLength(2);
    expect(new Set(letters.filter((_, i) => i % 2 === 0)).size).toBe(1);
    expect(new Set(letters.filter((_, i) => i % 2 === 1)).size).toBe(1);
    expect(letters[0]).not.toBe(letters[1]);
  });

  it("E12 separates two people in the same position", () => {
    const { letters } = group([...times(10, 0, "ANNA"), ...times(10, 0, "JOHN")]);
    expect(new Set(letters.slice(0, 10)).size).toBe(1);
    expect(letters[10]).not.toBe(letters[0]);
  });

  it("separates a name from a longer one that starts with it", () => {
    const { letters } = group([...times(5, 0, "ANNA K"), ...times(5, 0, "ANNA KOVACS"), ...times(5, 0, "ANNA")]);
    expect(new Set(letters).size).toBe(3);
  });

  it("separates people who share a family name", () => {
    const { letters } = group([...times(5, 0, "KOVACS ANNA"), ...times(5, 0, "KOVACS PETER")]);
    expect(new Set(letters).size).toBe(2);
  });

  it("does not judge a name by its beginning only", () => {
    const { letters } = group([...times(3, 0, "ALEXANDER WILLIAMS"), ...times(3, 0, "ALEXANDER WILLISON")]);
    expect(new Set(letters).size).toBe(2);
    // Longer than the compared strip: unreadable rather than cut.
    expect(group(times(2, 0, "ALEXANDER WILLIAMS WITH COMPANY")).letters).toEqual([null, null]);
  });

  it("E13 gives an empty label no letter", () => {
    expect(group([{ tile: 0 }, { tile: 1 }]).letters).toEqual([null, null]);
  });

  it("E14 goes on with AA and draws at most 40", () => {
    const names = distinctNames(41);
    const show = (n: number) => group(names.slice(0, n).map((label) => ({ tile: 0, label }))).ranked;
    const some = show(27);
    expect(some).toHaveLength(27);
    expect(some[26].letter).toBe("AA");
    const all = show(41);
    expect(all).toHaveLength(41);
    const { shown, leftOut } = renderPicture("K7F2", all);
    expect(shown).toHaveLength(MAX_LETTERS);
    expect(MAX_LETTERS).toBe(40);
    expect(leftOut).toBe(1);
  });
});
