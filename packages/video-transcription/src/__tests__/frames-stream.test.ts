import * as fs from "node:fs";
import * as path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { runFrames, scanVideo } from "../frames-cli.js";
import { countFrames } from "../frames-evidence.js";
import { cue, type FakeVideo, fakeTools, GRID, teamsFrame, workspace } from "./frames-fixtures.js";

const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0)) fs.rmSync(d, { recursive: true, force: true });
});
const A = teamsFrame([{ box: GRID[0], label: "ANNA", lit: true }]);

async function scan(video: FakeVideo, extra: string[] = ["--app", "teams"]) {
  const ws = workspace(dirs);
  ws.writeSrt([cue(0, 4, "Speaker 1")]);
  const fake = fakeTools(video);
  const errors: string[] = [];
  const io = { log() {}, warn() {}, error: (m: string) => errors.push(m) };
  const code = await runFrames(["--srt", ws.srt, ...extra], io, fake.tools);
  return { code, errors: errors.join("\n"), files: fs.readdirSync(ws.dir).sort(), fake };
}
const untouched = ["talk.mp4", "talk.srt"];

describe("frame scan", () => {
  it("E9 counts lines before the first picture as unlit", async () => {
    const cues = [cue(2, 6, "Speaker 1"), cue(12, 16, "Speaker 1")];
    const { tools } = fakeTools({ frames: Array.from({ length: 16 }, () => A), start: 10 });
    const result = await scanVideo("/v.mp4", "teams", cues, tools);
    const [before, during] = countFrames(cues, result.start, result.letters);
    expect(before).toEqual({ total: 8, letters: {} });
    expect(during.letters.A).toBe(8);
  });

  it("E10 passes an option-like path as absolute", async () => {
    const ws = workspace(dirs);
    ws.writeSrt([cue(0, 4, "Speaker 1")]);
    fs.writeFileSync(ws.file("--clip.mp4"), "x");
    const fake = fakeTools({ frames: Array.from({ length: 10 }, () => A) });
    const io = { log() {}, warn() {}, error() {} };
    const rel = path.relative(process.cwd(), ws.dir);
    const code = await runFrames(["--srt", ws.srt, `--video=${path.join(rel, "--clip.mp4")}`], io, fake.tools);
    expect(code).toBe(0);
    for (const args of [...fake.probed, ...fake.opened]) expect(args).toContain(path.resolve(ws.dir, "--clip.mp4"));
    expect(fake.opened.length).toBeGreaterThan(1);
  });

  it("X1 rejects an output that ends inside a frame", async () => {
    const r = await scan({ frames: [A, A, A, A, A, A, A, A, A, A], truncate: 100 });
    expect(r.code).toBe(1);
    expect(r.errors).toMatch(/middle of a frame/);
    expect(r.files).toEqual(untouched);
  });

  it("X2 reports ffmpeg's last error line", async () => {
    const r = await scan({
      frames: Array.from({ length: 10 }, () => A),
      exitCode: 1,
      stderr: "warning: x\nInvalid data found\n",
    });
    expect(r.code).toBe(1);
    expect(r.errors).toContain("Invalid data found");
    expect(r.errors).not.toContain("warning: x");
    expect(r.files).toEqual(untouched);
  });

  it("X3 names a missing ffprobe", async () => {
    const r = await scan({ frames: [A], missing: ["ffprobe"] });
    expect(r.code).toBe(1);
    expect(r.errors).toContain("ffprobe");
  });

  it("X4 asks for a video when there is no video track", async () => {
    for (const extra of [[], ["--app", "teams"]]) {
      const r = await scan({ frames: [A], stream: null }, extra);
      expect(r.code).toBe(1);
      expect(r.errors).toMatch(/video is needed/);
      expect(r.errors).not.toContain("--app");
    }
  });

  it("X5 refuses rotated or non-square pictures", async () => {
    for (const [stream, reason] of [
      [{ side_data_list: [{ rotation: -90 }] }, /rotated/],
      [{ sample_aspect_ratio: "4:3" }, /square/],
    ] as const) {
      const r = await scan({ frames: [A], stream });
      expect(r.code).toBe(1);
      expect(r.errors).toMatch(reason);
      expect(r.fake.opened).toEqual([]);
    }
  });
});
