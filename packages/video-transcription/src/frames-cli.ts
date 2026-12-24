/**
 * `pi-voiceid frames`: name transcript lines from the tile that Meet or Teams
 * highlights. Step one scans the video and writes a lettered picture; step two
 * takes the names read from it. Nothing leaves the machine.
 *
 * See change: add-speaker-names-from-video.
 */
import { createHash, randomBytes, randomInt } from "node:crypto";
import * as fs from "node:fs";
import * as path from "node:path";
import { execFileAsync, spawn } from "@blackbelt-technology/pi-dashboard-shared/platform/exec.js";
import { getDefaultRegistry } from "@blackbelt-technology/pi-dashboard-shared/tool-registry/index.js";
import { detectMeet, detectTeams, type MeetingApp, recogniseApp } from "./frames-detect.js";
import { type CueFrames, countFrames, judgeCues } from "./frames-evidence.js";
import { LabelGroups, type RankedGroup } from "./frames-labels.js";
import { MAX_LETTERS, renderPicture } from "./frames-picture.js";
import { type FramesTools, probeVideo, sampleFrames, streamFrames, type VideoInfo } from "./frames-stream.js";
import { checkMediaDuration, mediaCandidates } from "./media-resolve.js";
import { type Cue, hasNamedLabels, isAnonymousLabel, parseSrt, renderSrt } from "./srt-parse.js";
import { recordingId } from "./voiceprint.js";

export type { FramesTools } from "./frames-stream.js";

export interface FramesIo {
  log: (msg: string) => void;
  warn: (msg: string) => void;
  error: (msg: string) => void;
}

export const FRAMES_HELP = `pi-voiceid frames — name transcript lines from the highlighted tile of a Meet or Teams video.

Step 1: scan the video. Writes <name>.tiles.png and <name>.tiles.json beside the SRT.
  pi-voiceid frames --srt talk.srt [--video talk.mp4] [--app meet|teams]

Step 2: give the letters in the picture their names. Writes <name>.video.srt.
  pi-voiceid frames --srt talk.srt --names "K7F2: A=Anna Kiss; B=John Smith" [--output <path>]

Letters you leave out stay anonymous. Leave out a meeting room with several people.`;

const VIDEO_EXTENSIONS = [".mkv", ".mp4", ".mov"];
const DETECTORS = { meet: detectMeet, teams: detectTeams };
const APP_SAMPLES = 24;
/** Without characters that are easily confused when read from a picture. */
const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const SCAN_VERSION = 1;

// --------------------------------------------------------------- arguments

const SCAN_OPTIONS = ["srt", "video", "app"];
const NAME_OPTIONS = ["srt", "names", "output"];

/**
 * Strict parsing: the shared parser drops what it does not understand, and here
 * a dropped `--names` would start a new scan.
 */
function parseOptions(argv: string[]): Record<string, string> {
  const values: Record<string, string> = {};
  for (let i = 0; i < argv.length; i++) {
    const match = /^--([a-z]+)(?:=([\s\S]*))?$/.exec(argv[i]);
    const name = match?.[1] ?? "";
    if (!SCAN_OPTIONS.includes(name) && !NAME_OPTIONS.includes(name)) throw new Error(`frames: unexpected '${argv[i]}'`);
    if (name in values) throw new Error(`frames: --${name} is given twice`);
    let value = match?.[2];
    if (value === undefined && !argv[i + 1]?.startsWith("--")) value = argv[++i];
    if (!value?.trim()) throw new Error(`frames: --${name} needs a value`);
    values[name] = value;
  }
  checkOptions(values);
  return values;
}

/** Refuse a missing SRT, an unknown app, and options of the other step. */
function checkOptions(values: Record<string, string>): void {
  const [allowed, step] =
    "names" in values ? [NAME_OPTIONS, "with --names"] : [SCAN_OPTIONS, "without --names"];
  const misplaced = Object.keys(values).find((name) => !allowed.includes(name));
  if (misplaced) throw new Error(`frames: --${misplaced} cannot be used ${step}`);
  if (!values.srt) throw new Error("frames needs --srt");
  if (values.app && !(values.app in DETECTORS)) throw new Error(`frames: --app must be meet or teams, not '${values.app}'`);
}

// -------------------------------------------------------------------- files

const sha256 = (data: Buffer) => createHash("sha256").update(data).digest("hex");

function siblings(srtPath: string): { picture: string; scan: string; output: string } {
  const stem = path.join(path.dirname(srtPath), path.basename(srtPath).replace(/\.srt$/i, ""));
  return { picture: `${stem}.tiles.png`, scan: `${stem}.tiles.json`, output: `${stem}.video.srt` };
}

/** Write through a new owner-only file, so wider permissions of an old one never survive. */
function writePrivate(file: string, data: Buffer | string): void {
  const tmp = `${file}.${process.pid}.${randomBytes(6).toString("hex")}.tmp`;
  try {
    fs.writeFileSync(tmp, data, { mode: 0o600, flag: "wx" });
    fs.renameSync(tmp, file);
  } catch (err) {
    fs.rmSync(tmp, { force: true });
    throw err;
  }
}

interface Transcript {
  cues: Cue[];
  hash: string;
}

function readTranscript(srtPath: string): Transcript {
  const body = fs.readFileSync(srtPath);
  const cues = parseSrt(body.toString("utf8"));
  if (hasNamedLabels(cues)) throw new Error("this SRT already carries names or role labels — use the original transcript");
  if (!cues.some((c) => c.label !== undefined)) throw new Error("no [speaker] labels found in this SRT");
  return { cues, hash: sha256(body) };
}

function findVideo(srtPath: string, explicit: string | undefined): string {
  if (explicit) {
    if (fs.existsSync(explicit)) return explicit;
    throw new Error(`video file not found: ${explicit}`);
  }
  const candidates = mediaCandidates(srtPath).filter((p) => VIDEO_EXTENSIONS.includes(path.extname(p)));
  const found = candidates.find((p) => fs.existsSync(p));
  if (found) return found;
  throw new Error(
    `no video found for ${path.basename(srtPath)}. Tried:\n  ${candidates.join("\n  ")}\nPass --video <path> to name it.`,
  );
}

// --------------------------------------------------------------------- scan

interface VideoScan {
  app: MeetingApp;
  /** Seconds from the start of the recording to frame 0. */
  start: number;
  groups: RankedGroup[];
  /** Per frame, the letter of the one highlighted person. */
  letters: (string | null)[];
}

async function findApp(video: VideoInfo, end: number, tools: FramesTools): Promise<MeetingApp> {
  const hits = { meet: 0, teams: 0 };
  for await (const frame of sampleFrames(video, end, APP_SAMPLES, tools)) {
    if (detectMeet(frame).length > 0) hits.meet++;
    if (detectTeams(frame).length > 0) hits.teams++;
  }
  return recogniseApp(hits);
}

/** Find the highlighted person in every sampled frame of a recording. */
export async function scanVideo(
  videoPath: string,
  knownApp: MeetingApp | undefined,
  cues: Cue[],
  tools: FramesTools,
  warn: (msg: string) => void = () => {},
): Promise<VideoScan> {
  const video = await probeVideo(videoPath, tools);
  const lastCueEnd = cues.reduce((m, c) => Math.max(m, c.end), 0);
  const check = checkMediaDuration(video.duration, lastCueEnd);
  if (!check.ok) throw new Error(check.note);
  if (check.note) warn(check.note);
  const app = knownApp ?? (await findApp(video, video.duration || lastCueEnd, tools));
  const labels = new LabelGroups();
  const ids: (number | null)[] = [];
  for await (const frame of streamFrames(video, tools)) {
    const lit = DETECTORS[app](frame);
    ids.push(lit.length === 1 ? labels.add(frame, lit[0]) : null);
  }
  const groups = labels.ranked();
  if (groups.length === 0) {
    throw new Error(`no highlighted ${app === "meet" ? "Meet" : "Teams"} tile with a readable name was found in the video`);
  }
  const letterOf = new Map(groups.map((g) => [g.id, g.letter]));
  return { app, start: video.start, groups, letters: ids.map((id) => (id === null ? null : (letterOf.get(id) ?? null))) };
}

interface SavedScan {
  version: number;
  code: string;
  app: MeetingApp;
  letters: string[];
  cues: CueFrames[];
  pictureHash: string;
  srtHash: string;
  video: string;
  recordingId: string;
}

function readScan(file: string): SavedScan | undefined {
  try {
    const scan = JSON.parse(fs.readFileSync(file, "utf8")) as SavedScan;
    return scan.version === SCAN_VERSION && Array.isArray(scan.cues) && Array.isArray(scan.letters) ? scan : undefined;
  } catch {
    return undefined;
  }
}

function newCode(previous: string | undefined): string {
  for (;;) {
    const code = Array.from({ length: 4 }, () => CODE_ALPHABET[randomInt(CODE_ALPHABET.length)]).join("");
    if (code !== previous) return code;
  }
}

async function scan(options: Record<string, string>, io: FramesIo, tools: FramesTools): Promise<number> {
  const { cues, hash } = readTranscript(options.srt);
  const video = path.resolve(findVideo(options.srt, options.video));
  const id = recordingId(video);
  io.log(`scanning ${path.basename(video)} …`);
  const result = await scanVideo(video, options.app as MeetingApp | undefined, cues, tools, io.warn);
  const files = siblings(options.srt);
  const code = newCode(readScan(files.scan)?.code);
  const { png, shown, leftOut } = renderPicture(code, result.groups);
  const letters = shown.map((g) => g.letter);
  const known = new Set(letters);
  const saved: SavedScan = {
    version: SCAN_VERSION,
    code,
    app: result.app,
    letters,
    cues: countFrames(cues, result.start, result.letters.map((l) => (l !== null && known.has(l) ? l : null))),
    pictureHash: sha256(png),
    srtHash: hash,
    video,
    recordingId: id,
  };
  writePrivate(files.picture, png);
  writePrivate(files.scan, JSON.stringify(saved));
  io.log(`${result.app === "meet" ? "Meet" : "Teams"} recording, ${letters.length} letter(s), scan code ${code}`);
  for (const g of shown) io.log(`  ${g.letter.padEnd(3)} highlighted for about ${Math.round(g.frames / 2)} s`);
  if (leftOut > 0) io.log(`  ${leftOut} rarer label(s) left out (the picture shows ${MAX_LETTERS}); their lines stay anonymous`);
  io.log(`picture: ${files.picture}`);
  io.log(`next: read the names from the picture, then run this command with --names "${code}: A=<name>; B=<name>"`);
  return 0;
}

// -------------------------------------------------------------------- names

/** Why a name cannot be used, or undefined. It must survive a round trip through an SRT. */
function nameProblem(name: string): string | undefined {
  if (!name) return "the name is empty";
  if (/\p{Cc}/u.test(name)) return "the name has control characters";
  if (isAnonymousLabel(name)) return "this is an anonymous label, not a name";
  const [back] = parseSrt(renderSrt([{ index: "1", start: 0, end: 1, label: name, text: "x" }]));
  if (back?.label !== name) return "it would not be read back as a speaker name (1-40 characters, with a capital, no ']')";
  return undefined;
}

function parseNames(value: string, saved: SavedScan): Map<string, string> {
  const match = /^\s*([A-Za-z0-9]{4})\s*:([\s\S]*)$/.exec(value);
  if (!match) throw new Error('--names must start with the scan code shown in the picture, like "K7F2: A=Anna Kiss"');
  if (match[1].toUpperCase() !== saved.code) {
    throw new Error(`scan code ${match[1]} is not the current one — read the names from the current picture, or scan again`);
  }
  const names = new Map<string, string>();
  for (const entry of match[2].replace(/;\s*$/, "").split(";")) {
    const at = entry.indexOf("=");
    const letter = entry.slice(0, Math.max(0, at)).trim().toUpperCase();
    const name = entry.slice(at + 1).trim().normalize("NFC");
    const problem =
      at === -1
        ? "expected <letter>=<name>"
        : !saved.letters.includes(letter)
          ? "this letter is not in the scan"
          : names.has(letter)
            ? "this letter is given twice"
            : nameProblem(name);
    if (problem) throw new Error(`--names entry '${entry.trim()}': ${problem}`);
    names.set(letter, name);
  }
  return names;
}

/** The saved scan, if the transcript, picture and video are still the scanned ones. */
function currentScan(files: { picture: string; scan: string }, transcript: Transcript): SavedScan {
  const again = (reason: string) => new Error(`${reason} — scan again (run frames without --names)`);
  const saved = readScan(files.scan);
  if (!saved) throw again(`no readable scan at ${files.scan}`);
  if (saved.srtHash !== transcript.hash || saved.cues.length !== transcript.cues.length) {
    throw again("the transcript changed after the scan");
  }
  const unchanged = (check: () => boolean) => {
    try {
      return check();
    } catch {
      return false; // gone or unreadable
    }
  };
  if (!unchanged(() => sha256(fs.readFileSync(files.picture)) === saved.pictureHash)) {
    throw again("the picture is missing or not from this scan");
  }
  if (!unchanged(() => recordingId(saved.video) === saved.recordingId)) {
    throw again("the video is missing or changed after the scan");
  }
  return saved;
}

/** Quote for a POSIX shell, or PowerShell on Windows: names must never run as code. */
export function quote(value: string, platform: NodeJS.Platform = process.platform): string {
  return `'${value.replaceAll("'", platform === "win32" ? "''" : "'\\''")}'`;
}

function applyNames(options: Record<string, string>, io: FramesIo): number {
  const files = siblings(options.srt);
  const output = options.output ?? files.output;
  const occupied = () => new Error(`${output} already exists — pass --output <path> to write somewhere else`);
  if (fs.lstatSync(output, { throwIfNoEntry: false })) throw occupied();
  const transcript = readTranscript(options.srt);
  const saved = currentScan(files, transcript);
  const names = parseNames(options.names, saved);
  const judged = judgeCues(saved.app, transcript.cues, saved.cues, names);
  const labelled = transcript.cues.filter((c) => c.label !== undefined).length;
  const named = judged.filter((n) => n !== undefined).length;
  if (named === 0) throw new Error("no line has strong enough evidence for these names — nothing written");
  const body = renderSrt(transcript.cues.map((c, i) => ({ ...c, label: judged[i] ?? c.label })));
  try {
    fs.writeFileSync(output, body, { encoding: "utf8", flag: "wx" });
  } catch (err) {
    throw (err as NodeJS.ErrnoException).code === "EEXIST" ? occupied() : err;
  }
  io.log(`wrote ${output}: ${named} of ${labelled} lines named, ${labelled - named} left as they were`);
  io.log("To name the remaining lines by voice, enroll the people (stores voice data, ask them first):");
  for (const name of new Set(judged.filter((n) => n !== undefined))) {
    io.log(
      `  pi-voiceid enroll --name=${quote(name)} --label=${quote(name)} --srt=${quote(output)} --audio=${quote(saved.video)}`,
    );
  }
  io.log(`then run: pi-voiceid label --srt=${quote(options.srt)} --audio=${quote(saved.video)}`);
  return 0;
}

// ----------------------------------------------------------------- dispatch

function defaultTools(): FramesTools {
  return {
    resolve: (name) => {
      try {
        const r = getDefaultRegistry().resolve(name);
        return r.ok && r.path ? r.path : null;
      } catch {
        return null;
      }
    },
    run: async (file, args) => {
      const { stdout, stderr } = await execFileAsync(file, args);
      return { stdout: String(stdout), stderr: String(stderr) };
    },
    open: (file, args) => {
      const child = spawn(file, args, { stdio: ["ignore", "pipe", "pipe"] });
      if (!child.stdout || !child.stderr) throw new Error("ffmpeg started without output pipes");
      let stderr = "";
      child.stderr.on("data", (d) => {
        stderr = (stderr + String(d)).slice(-4000);
      });
      const exit = new Promise<{ code: number | null; stderr: string }>((resolve, reject) => {
        child.on("error", reject);
        child.on("close", (code) => resolve({ code, stderr }));
      });
      exit.catch(() => {}); // the reader reports it; never an unhandled rejection
      return { stdout: child.stdout, exit, kill: () => child.kill() };
    },
  };
}

export async function runFrames(argv: string[], io: FramesIo, tools: FramesTools = defaultTools()): Promise<number> {
  try {
    const options = parseOptions(argv);
    return "names" in options ? applyNames(options, io) : await scan(options, io, tools);
  } catch (err) {
    io.error(err instanceof Error ? err.message : String(err));
    return 1;
  }
}
