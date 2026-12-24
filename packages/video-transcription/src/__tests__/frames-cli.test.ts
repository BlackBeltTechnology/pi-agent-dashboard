import * as fs from "node:fs";
import * as path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { quote } from "../frames-cli.js";
import type { Frame } from "../frames-detect.js";
import { type Cue, parseSrtFile } from "../srt-parse.js";
import { runVoiceId } from "../voiceid.js";
import { cue, fakeTools, GRID, teamsFrame, type Workspace, workspace } from "./frames-fixtures.js";

const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0)) fs.rmSync(d, { recursive: true, force: true });
});

const lit = (label?: string) => teamsFrame([{ box: GRID[0], label, lit: true }, { box: GRID[1], label: "OTHER" }]);
const A = lit("ANNA");
const B = lit("JOHN");
const NONE = teamsFrame([{ box: GRID[0], label: "ANNA" }]);
const BOTH = teamsFrame([{ box: GRID[0], label: "ANNA", lit: true }, { box: GRID[3], label: "JOHN", lit: true }]);
const shown = (...parts: [Frame, number][]) => parts.flatMap(([f, seconds]) => Array.from({ length: seconds * 2 }, () => f));

/** Anna talks 0-10 s, John 10-18 s; both are clearly highlighted. */
const CUES: Cue[] = [cue(0, 10, "Speaker 1", "one"), cue(10, 18, "Speaker 2", "two")];
const VIDEO = shown([A, 11], [B, 9]);

function session(frames: Frame[] = VIDEO, cues: Cue[] = CUES, ws: Workspace = workspace(dirs)) {
  ws.writeSrt(cues);
  const fake = fakeTools({ frames });
  const logs: string[] = [];
  const errors: string[] = [];
  const unused = async () => {
    throw new Error("frames must not load a model or audio");
  };
  const run = (...args: string[]) => {
    logs.length = 0;
    errors.length = 0;
    return runVoiceId(["frames", ...args], {
      env: {},
      home: ws.dir,
      log: (m) => logs.push(m),
      warn: (m) => logs.push(m),
      error: (m) => errors.push(m),
      resolveModel: unused,
      loadEmbedder: unused,
      decodeAudio: unused,
      getDuration: unused,
      frames: fake.tools,
    });
  };
  const scan = async () => {
    expect(await run("--srt", ws.srt, "--app", "teams"), errors.join("\n")).toBe(0);
    return JSON.parse(fs.readFileSync(ws.file("talk.tiles.json"), "utf8")).code as string;
  };
  return { ws, fake, logs, errors, run, scan, name: (names: string) => run("--srt", ws.srt, "--names", names) };
}
const exists = (ws: Workspace, name: string) => fs.existsSync(ws.file(name));

describe("frames step one", () => {
  it("writes a readable picture and a scan that names two letters", async () => {
    const s = session();
    const code = await s.scan();
    expect(code).toMatch(/^[A-Z0-9]{4}$/);
    expect(fs.readFileSync(s.ws.file("talk.tiles.png")).subarray(1, 4).toString()).toBe("PNG");
    expect(s.logs.join("\n")).toContain(code);
    expect(await s.scan()).not.toBe(code);
  });

  it("E26 refuses named and unlabelled transcripts before scanning", async () => {
    for (const cues of [[cue(0, 4, "Anna")], [cue(0, 4)]]) {
      const s = session(VIDEO, cues);
      expect(await s.run("--srt", s.ws.srt, "--app", "teams")).toBe(1);
      expect(s.errors.join()).not.toBe("");
      expect(s.fake.opened).toEqual([]);
    }
  });

  it.skipIf(process.platform === "win32")("X7 tightens the mode of existing scan files", async () => {
    const s = session();
    for (const f of ["talk.tiles.png", "talk.tiles.json"]) {
      fs.writeFileSync(s.ws.file(f), "old");
      fs.chmodSync(s.ws.file(f), 0o644);
    }
    await s.scan();
    for (const f of ["talk.tiles.png", "talk.tiles.json"]) expect(fs.statSync(s.ws.file(f)).mode & 0o777).toBe(0o600);
  });

  it("X8 fails when nothing is found", async () => {
    for (const frame of [NONE, lit()]) {
      const s = session(shown([frame, 20]));
      expect(await s.run("--srt", s.ws.srt, "--app", "teams")).toBe(1);
      expect(s.errors.join()).toMatch(/no highlighted/i);
      expect(fs.readdirSync(s.ws.dir).sort()).toEqual(["talk.mp4", "talk.srt"]);
    }
  });

  it("E19 a frame with two highlighted tiles counts for neither", async () => {
    const s = session(shown([A, 11], [BOTH, 9]));
    const code = await s.scan();
    expect(await s.name(`${code}: A=Anna`)).toBe(0);
    expect(parseSrtFile(s.ws.file("talk.video.srt")).map((c) => c.label)).toEqual(["Anna", "Speaker 2"]);
  });
});

describe("frames step two", () => {
  it("E25 leaves a sound annotation alone", async () => {
    const s = session(VIDEO, [cue(0, 7, "Speaker 1"), cue(7, 10, undefined, "[music]"), cue(10, 18, "Speaker 2")]);
    const code = await s.scan();
    expect(await s.name(`${code}: A=Anna`)).toBe(0);
    const out = fs.readFileSync(s.ws.file("talk.video.srt"), "utf8");
    expect(out).toContain("\n[music]\n");
    expect(out).toContain("[Anna] hello");
  });

  it("E27 names the bad entry and writes nothing", async () => {
    const s = session();
    const code = await s.scan();
    const long = "N".repeat(41);
    for (const [entries, shownEntry] of [
      ["Z=Zoe", "Z=Zoe"],
      ["A=Anna; A=Bob", "A=Bob"],
      ["A=", "A="],
      ["A=Speaker 2", "A=Speaker 2"],
      ["A=anna", "A=anna"],
      ["A=Anna [Ext]", "A=Anna [Ext]"],
      [`A=${long}`, `A=${long}`],
      ["A=An\u001bna", "A="],
    ]) {
      expect(await s.name(`${code}: ${entries}`), entries).toBe(1);
      expect(s.errors.join()).toContain(shownEntry);
      expect(exists(s.ws, "talk.video.srt")).toBe(false);
    }
  });

  it("E28 accepts a comma in a name", async () => {
    const s = session();
    const code = await s.scan();
    expect(await s.name(`${code}: A=Kiss, Anna; B=John Smith`)).toBe(0);
    expect(parseSrtFile(s.ws.file("talk.video.srt")).map((c) => c.label)).toEqual(["Kiss, Anna", "John Smith"]);
  });

  it("E29 refuses incomplete or misplaced options without touching the scan", async () => {
    const s = session();
    const code = await s.scan();
    const read = () => ["talk.tiles.png", "talk.tiles.json"].map((f) => fs.readFileSync(s.ws.file(f), "base64"));
    const before = read();
    const srt = ["--srt", s.ws.srt];
    for (const args of [
      [...srt, "--names"],
      [...srt, "--names="],
      [...srt, "--names", "--output", "x.srt"],
      [...srt, "--name", "A=Anna"],
      [...srt, "--names", `${code}: A=Anna`, "--video", s.ws.media],
      [...srt, "--output", s.ws.file("x.srt")],
      [...srt, "stray"],
      [...srt, "--app", "zoom"],
    ]) {
      expect(await s.run(...args), args.join(" ")).toBe(1);
      expect(s.errors.join()).not.toBe("");
      expect(read()).toEqual(before);
    }
  });

  it("E30 keeps the label of an unnamed letter and counts both", async () => {
    const s = session();
    const code = await s.scan();
    expect(await s.name(`${code}: A=Anna`)).toBe(0);
    expect(parseSrtFile(s.ws.file("talk.video.srt")).map((c) => c.label)).toEqual(["Anna", "Speaker 2"]);
    expect(s.logs.join("\n")).toMatch(/1 of 2 lines named, 1 left/);
  });

  it("X6 asks for a new scan when anything changed", async () => {
    const changes: [string, (ws: Workspace) => void][] = [
      ["srt edited", (ws) => fs.appendFileSync(ws.srt, "\n")],
      ["video replaced", (ws) => fs.writeFileSync(ws.media, "other bytes")],
      ["video deleted", (ws) => fs.rmSync(ws.media)],
      ["picture replaced", (ws) => fs.writeFileSync(ws.file("talk.tiles.png"), "x")],
      ["picture deleted", (ws) => fs.rmSync(ws.file("talk.tiles.png"))],
      ["json deleted", (ws) => fs.rmSync(ws.file("talk.tiles.json"))],
      ["json cut", (ws) => {
        const f = ws.file("talk.tiles.json");
        const body = fs.readFileSync(f, "utf8");
        fs.writeFileSync(f, body.slice(0, body.length / 2));
      }],
    ];
    for (const [what, change] of changes) {
      const s = session();
      const code = await s.scan();
      change(s.ws);
      expect(await s.name(`${code}: A=Anna`), what).toBe(1);
      expect(s.errors.join(), what).toMatch(/scan again/);
      expect(exists(s.ws, "talk.video.srt")).toBe(false);
    }
    const s = session();
    const old = await s.scan();
    await s.scan();
    expect(await s.name(`${old}: A=Anna`)).toBe(1);
    expect(s.errors.join()).toMatch(/scan again/);
    expect(exists(s.ws, "talk.video.srt")).toBe(false);
  });

  it("E31 never replaces an existing output", async () => {
    const s = session();
    const code = await s.scan();
    fs.writeFileSync(s.ws.file("talk.named.srt"), "named");
    fs.writeFileSync(s.ws.file("talk.video.srt"), "video");
    expect(await s.name(`${code}: A=Anna`)).toBe(1);
    expect(s.errors.join()).toContain("--output");
    expect(fs.readFileSync(s.ws.file("talk.named.srt"), "utf8")).toBe("named");
    expect(fs.readFileSync(s.ws.file("talk.video.srt"), "utf8")).toBe("video");
    const other = s.ws.file("other.srt");
    expect(await s.run("--srt", s.ws.srt, "--names", `${code}: A=Anna`, "--output", other)).toBe(0);
    expect(parseSrtFile(other)[0].label).toBe("Anna");
    expect(await s.run("--srt", s.ws.srt, "--names", `${code}: A=Anna`, "--output", s.ws.srt)).toBe(1);
  });

  it("E32 keeps numbers, times and wording, and the source", async () => {
    const ws = workspace(dirs, "Talk", ".SRT");
    const s = session(VIDEO, [...CUES, cue(18, 19, "Speaker 3", "three")], ws);
    const source = fs.readFileSync(ws.srt);
    expect(await s.run("--srt", ws.srt, "--app", "teams")).toBe(0);
    const { code } = JSON.parse(fs.readFileSync(ws.file("Talk.tiles.json"), "utf8"));
    expect(await s.name(`${code}: A=Anna`)).toBe(0);
    const strip = (cues: Cue[]) => cues.map(({ label: _, ...rest }) => rest);
    const out = parseSrtFile(ws.file("Talk.video.srt"));
    expect(strip(out)).toEqual(strip(parseSrtFile(ws.srt)));
    expect(out.map((c) => c.label)).toEqual(["Anna", "Speaker 2", "Speaker 3"]);
    expect(fs.readFileSync(ws.srt).equals(source)).toBe(true);
    const hint = s.logs.find((l) => l.includes("enroll --name")) ?? "";
    expect(hint).toContain("--audio");
    expect(hint).toContain(path.basename(ws.media));
    const label = s.logs.find((l) => l.includes("pi-voiceid label")) ?? "";
    expect(label).toContain(`--audio=${quote(ws.media)}`);
  });

  it("E33 writes nothing when no line qualifies", async () => {
    const s = session(shown([A, 5], [B, 5], [A, 5], [B, 5]), [cue(0, 19, "Speaker 1")]);
    const code = await s.scan();
    expect(await s.name(`${code}: A=Anna; B=John`)).toBe(1);
    expect(exists(s.ws, "talk.video.srt")).toBe(false);
  });

  it("quotes names in the printed enroll command", async () => {
    const s = session();
    const code = await s.scan();
    expect(await s.name(`${code}: A=Anna $(x) O'Neil`)).toBe(0);
    const hint = s.logs.find((l) => l.includes("enroll --name")) ?? "";
    expect(hint).toContain(quote("Anna $(x) O'Neil"));
    expect(quote("Anna $(x) O'Neil", "linux")).toBe("'Anna $(x) O'\\''Neil'");
    expect(quote("Anna $(x) O'Neil", "win32")).toBe("'Anna $(x) O''Neil'");
  });
});
