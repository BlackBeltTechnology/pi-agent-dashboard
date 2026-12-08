// Media window computation — change: add-omni-embedding-retrieval, design D7.
// test-plan #E38 (SRT cue-aligned audio windows, BVA), #E39 (fixed 30 s fallback), #E40 (video 16 s windows).
// Pure functions: durations + SRT text in, windows out. No ffmpeg, no sidecar.
import { describe, expect, it } from "vitest";
import { parseSrt, segmentAudio, segmentVideo } from "../media.js";

const srt = (ends: number[]): string => {
  let prev = 0;
  return ends
    .map((e, i) => {
      const ts = (s: number) => `00:${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")},000`;
      const block = `${i + 1}\n${ts(prev)} --> ${ts(e)}\nline ${i}\n`;
      prev = e;
      return block;
    })
    .join("\n");
};

const covers = (ws: Array<{ start: number; end: number }>, total: number) => {
  expect(ws[0].start).toBe(0);
  expect(ws[ws.length - 1].end).toBe(total);
  for (let i = 1; i < ws.length; i++) expect(ws[i].start).toBe(ws[i - 1].end); // contiguous, no gap, no overlap
};

describe("parseSrt", () => {
  it("reads cue start/end seconds, tolerating CRLF, `.` decimals and a BOM", () => {
    const cues = parseSrt("\uFEFF1\r\n00:00:01,500 --> 00:00:04.250\r\nhello\r\n\r\n2\r\n00:01:00,000 --> 01:00:00,000\r\nworld\r\n");
    expect(cues).toEqual([{ start: 1.5, end: 4.25 }, { start: 60, end: 3600 }]);
  });
  it("returns no cues for text without timing lines", () => {
    expect(parseSrt("not an srt")).toEqual([]);
  });
});

describe("segmentAudio with SRT cues (E38)", () => {
  const cues = parseSrt(srt([12, 31, 50, 58, 77, 95]));

  it("95 s audio, cues ending 12/31/50/58/77/95: every window cue-aligned, within [20,40] s, covering [0,95]", () => {
    const ws = segmentAudio(95, cues);
    covers(ws, 95);
    const boundaries = new Set([0, ...cues.map((c) => c.end)]);
    for (const w of ws) {
      expect(boundaries.has(w.start) && boundaries.has(w.end)).toBe(true);
      expect(w.end - w.start).toBeGreaterThanOrEqual(20);
      expect(w.end - w.start).toBeLessThanOrEqual(40);
    }
  });

  it("prefers the boundary closest to the 30 s target", () => {
    expect(segmentAudio(95, cues)[0]).toEqual({ start: 0, end: 31 });
  });

  it("no cue boundary inside [20,40] from the cursor → cuts at the 30 s target, still contiguous and in range", () => {
    const ws = segmentAudio(100, parseSrt(srt([5, 10, 15, 100])));
    covers(ws, 100);
    for (const w of ws) {
      expect(w.end - w.start).toBeGreaterThanOrEqual(20);
      expect(w.end - w.start).toBeLessThanOrEqual(40);
    }
  });

  it("a short tail is never left under the 20 s minimum", () => {
    const ws = segmentAudio(45, parseSrt(srt([30, 45])));
    covers(ws, 45);
    for (const w of ws) expect(w.end - w.start).toBeGreaterThanOrEqual(20);
  });
});

describe("segmentAudio without SRT (E39)", () => {
  it("95 s → fixed 30 s windows covering [0,95]", () => {
    const ws = segmentAudio(95);
    covers(ws, 95);
    expect(ws.slice(0, -1).every((w) => w.end - w.start === 30)).toBe(true);
    expect(ws).toEqual([{ start: 0, end: 30 }, { start: 30, end: 60 }, { start: 60, end: 90 }, { start: 90, end: 95 }]);
  });
  it("15 s → one [0,15] window", () => {
    expect(segmentAudio(15)).toEqual([{ start: 0, end: 15 }]);
  });
  it("an SRT that parsed to zero cues falls back to fixed windows", () => {
    expect(segmentAudio(15, [])).toEqual([{ start: 0, end: 15 }]);
  });
  it("zero or negative duration yields no windows", () => {
    expect(segmentAudio(0)).toEqual([]);
  });
});

describe("segmentVideo (E40)", () => {
  it("50 s video → 4 windows of at most 16 s covering [0,50]", () => {
    const ws = segmentVideo(50);
    expect(ws).toHaveLength(4);
    covers(ws, 50);
    for (const w of ws) expect(w.end - w.start).toBeLessThanOrEqual(16);
  });
  it("exactly 16 s → a single window", () => {
    expect(segmentVideo(16)).toEqual([{ start: 0, end: 16 }]);
  });
});
