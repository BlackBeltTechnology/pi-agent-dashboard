/**
 * Bake redaction into a footage clip from a declarative JSON spec (Node built-ins + ffmpeg/ffprobe only).
 *
 *     npx --yes tsx redact.ts <in> <out> --spec redact.json [--crf 16] [--dry-run] [--strict]
 *
 * Spec (every box in SOURCE-frame pixels, before crop/scale; every time on the
 * UNTRIMMED source timeline — the script shifts windows by `trim.from`):
 *
 *     {
 *       "trim":  {"from": 12.0, "to": 20.0},        // optional; cut the clip in the same pass
 *       "speed": 1.0,                                // optional (> 0); 2 = twice as fast
 *       "fps":   30,                                 // optional output fps (default 30)
 *       "crop":  {"top": 125, "bottom": 90, "left": 0, "right": 0},
 *       "delogo": [{"x": 750, "y": 410, "w": 640, "h": 110, "from": 0, "to": 46.9}],
 *       "blur_when": [{"x": 836, "y": 338, "w": 180, "h": 56, "pad_s": 0.25,
 *                      "detect": {"x": 820, "y": 300, "w": 220, "h": 30,
 *                                 "rgb": [20, 40, 90], "tol": 30, "min_ratio": 0.6}}]
 *     }
 *
 * Filter order: trim -> delogo -> blur -> crop -> speed (setpts) -> fps -> encode.
 * A `blur_when` detect box is sampled every 0.25 s; it is active when the share of
 * pixels within `tol` of `rgb` (every channel) is >= `min_ratio`. Active samples
 * merge into windows padded by `pad_s`; the blur is enabled only inside them.
 *
 * ffmpeg always runs from an argument vector (never a shell). Output goes to
 * `<out>.partial` and is renamed on success; on failure nothing is left at `<out>`.
 * `--dry-run` prints the windows and the filter graph and writes nothing.
 */
import { spawn } from "node:child_process";
import * as fs from "node:fs";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

const SAMPLE_FPS = 4;
const STEP = 1 / SAMPLE_FPS;
const DEFAULT_FPS = 30;
const DEFAULT_PAD_S = 0.25;
const TIMEOUT_MS = 3_600_000; // one clip; a hung ffmpeg/ffprobe must not stall a batch
const KILL_GRACE_MS = 5_000;

const USAGE = "usage: redact.ts <in> <out> --spec redact.json [--crf 16] [--dry-run] [--strict]";

interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

interface TimeRange {
  from: number;
  to: number;
}

interface Detector extends Box {
  rgb: [number, number, number];
  tol: number;
  min_ratio: number;
}

interface Spec {
  trim?: TimeRange;
  speed?: number;
  fps?: number;
  crop?: { top?: number; bottom?: number; left?: number; right?: number };
  delogo?: Array<Box & TimeRange>;
  blur_when?: Array<Box & { pad_s?: number; detect: Detector }>;
}

type Window = [start: number, end: number];
type Sample = [time: number, ratio: number];

interface RunResult {
  code: number | null;
  stdout: Buffer;
  stderr: Buffer;
}

/** Runs a command to its end; rejects when it cannot start, times out or is interrupted. */
export type Runner = (argv: string[]) => Promise<RunResult>;

export class SpecError extends Error {
  readonly field: string;

  constructor(field: string, message: string) {
    super(`${field}: ${message}`);
    this.field = field;
  }
}

class InterruptedError extends Error {}

// ------------------------------------------------------------------- processes

export function runProcess(argv: string[], options: { timeoutMs?: number; signal?: AbortSignal } = {}): Promise<RunResult> {
  const { timeoutMs = TIMEOUT_MS, signal } = options;
  if (signal?.aborted) return Promise.reject(new InterruptedError("interrupted"));
  return new Promise((resolve, reject) => {
    const child = spawn(argv[0], argv.slice(1), { stdio: ["ignore", "pipe", "pipe"], windowsHide: true });
    const stdout: Buffer[] = [];
    const stderr: Buffer[] = [];
    child.stdout.on("data", (chunk: Buffer) => stdout.push(chunk));
    child.stderr.on("data", (chunk: Buffer) => stderr.push(chunk));

    let stopped: Error | undefined;
    let killTimer: NodeJS.Timeout | undefined;
    const release = () => {
      clearTimeout(timer);
      clearTimeout(killTimer);
      signal?.removeEventListener("abort", onAbort);
    };
    /** Rejects once the process is gone, without waiting for its pipes: another process may still hold them. */
    const rejectWhenExited = () => {
      if (!stopped || (child.exitCode === null && child.signalCode === null)) return;
      release();
      child.stdout.destroy();
      child.stderr.destroy();
      reject(stopped);
    };
    const stop = (reason: Error, killSignal: NodeJS.Signals) => {
      stopped ??= reason;
      child.kill(killSignal);
      rejectWhenExited();
    };
    const timer = setTimeout(
      () => stop(new Error(`${argv[0]} timed out after ${timeoutMs / 1000}s`), "SIGKILL"),
      timeoutMs,
    );
    const onAbort = () => {
      killTimer = setTimeout(() => child.kill("SIGKILL"), KILL_GRACE_MS);
      stop(new InterruptedError("interrupted"), "SIGTERM");
    };
    signal?.addEventListener("abort", onAbort, { once: true });

    child.on("error", (error) => {
      release();
      reject(new Error(`cannot run ${argv[0]}: ${error.message}`));
    });
    child.on("exit", rejectWhenExited);
    child.on("close", (code) => {
      release();
      resolve({ code, stdout: Buffer.concat(stdout), stderr: Buffer.concat(stderr) });
    });
  });
}

const errorTail = (result: RunResult, length: number): string => result.stderr.toString("utf8").slice(-length);

// --------------------------------------------------------------------- numbers

// `toExponential` and `toFixed` round an exact tie up. The filter graphs and windows round it to even.
// 60 digits are enough to tell an exact tie from a value next to it.

/** A number as ffmpeg options take it: 6 significant digits, like C's `%g`. */
export function formatNumber(value: number): string {
  const tie = /^(\d\.\d{4}[02468])50*(e.+)$/.exec(value.toExponential(60));
  const rounded = tie ? tie[1] + tie[2] : value.toExponential(5);
  const exponent = Number(rounded.split("e")[1]);
  if (exponent >= -4 && exponent < 6) return String(Number(rounded));
  const mantissa = Number(rounded.split("e")[0]);
  return `${mantissa}e${exponent < 0 ? "-" : "+"}${String(Math.abs(exponent)).padStart(2, "0")}`;
}

function roundTo3(value: number): number {
  const tie = /^(\d+\.\d\d[02468])50*$/.exec(value.toFixed(60));
  return Number(tie ? tie[1] : value.toFixed(3));
}

// ------------------------------------------------------------------ validation

const show = (value: unknown): string => JSON.stringify(value ?? null);

function typeName(value: unknown): string {
  if (value === null) return "null";
  return Array.isArray(value) ? "array" : typeof value;
}

function checkNumber(value: unknown, field: string, { positive = false } = {}): number {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    throw new SpecError(field, `must be a finite number, got ${show(value)}`);
  }
  if (value < 0 || (positive && value === 0)) {
    throw new SpecError(field, `must be ${positive ? "> 0" : ">= 0"}, got ${value}`);
  }
  return value;
}

function checkObject(value: unknown, field: string): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new SpecError(field, `must be an object, got ${typeName(value)}`);
  }
  return value as Record<string, unknown>;
}

function checkObjects(value: unknown, field: string): Record<string, unknown>[] {
  if (!Array.isArray(value)) throw new SpecError(field, `must be a list, got ${typeName(value)}`);
  return value.map((entry, i) => checkObject(entry, `${field}[${i}]`));
}

function checkBox(box: Record<string, unknown>, field: string, W: number, H: number): void {
  const x = checkNumber(box.x, `${field}.x`);
  const y = checkNumber(box.y, `${field}.y`);
  const w = checkNumber(box.w, `${field}.w`, { positive: true });
  const h = checkNumber(box.h, `${field}.h`, { positive: true });
  if (x + w > W || y + h > H) {
    throw new SpecError(field, `box x=${x} y=${y} w=${w} h=${h} lies outside the ${W}x${H} source frame`);
  }
}

function checkTimeRange(range: Record<string, unknown>, field: string): void {
  const from = checkNumber(range.from, `${field}.from`);
  const to = checkNumber(range.to, `${field}.to`);
  if (from >= to) throw new SpecError(field, `'from' (${from}) must be less than 'to' (${to})`);
}

function checkCrop(crop: Record<string, unknown>, W: number, H: number): void {
  const side = (name: string) => (name in crop ? checkNumber(crop[name], `crop.${name}`) : 0);
  const [top, bottom, left, right] = ["top", "bottom", "left", "right"].map(side);
  if (H - top - bottom < 2 || W - left - right < 2) {
    throw new SpecError("crop", `must leave at least 2x2 px of the ${W}x${H} frame`);
  }
}

function checkDetector(value: unknown, field: string, W: number, H: number): void {
  if (typeName(value) !== "object") throw new SpecError(field, "is required");
  const detect = value as Record<string, unknown>;
  checkBox(detect, field, W, H);
  if ((detect.w as number) < 1 || (detect.h as number) < 1) throw new SpecError(field, "must be at least 1x1 px");
  const { rgb } = detect;
  const isChannel = (c: unknown) => Number.isInteger(c) && (c as number) >= 0 && (c as number) <= 255;
  if (!Array.isArray(rgb) || rgb.length !== 3 || !rgb.every(isChannel)) {
    throw new SpecError(`${field}.rgb`, `must be three integers 0-255, got ${show(rgb)}`);
  }
  const tol = checkNumber(detect.tol, `${field}.tol`);
  if (tol > 255) throw new SpecError(`${field}.tol`, `must be in [0, 255], got ${tol}`);
  const ratio = checkNumber(detect.min_ratio, `${field}.min_ratio`);
  if (ratio <= 0 || ratio > 1) throw new SpecError(`${field}.min_ratio`, `must be in (0, 1], got ${ratio}`);
}

/** Throws a SpecError naming the first invalid field (e.g. `blur_when[0].detect.min_ratio`). */
export function validate(value: unknown, W: number, H: number): asserts value is Spec {
  const spec = checkObject(value, "spec");
  const trim = "trim" in spec ? checkObject(spec.trim, "trim") : undefined;
  const crop = "crop" in spec ? checkObject(spec.crop, "crop") : {};
  const delogo = "delogo" in spec ? checkObjects(spec.delogo, "delogo") : [];
  const blurs = "blur_when" in spec ? checkObjects(spec.blur_when, "blur_when") : [];
  if (trim) checkTimeRange(trim, "trim");
  if ("speed" in spec) checkNumber(spec.speed, "speed", { positive: true });
  if ("fps" in spec) checkNumber(spec.fps, "fps", { positive: true });
  checkCrop(crop, W, H);
  for (const [i, logo] of delogo.entries()) {
    checkBox(logo, `delogo[${i}]`, W, H);
    checkTimeRange(logo, `delogo[${i}]`);
  }
  for (const [i, blur] of blurs.entries()) {
    const field = `blur_when[${i}]`;
    checkBox(blur, field, W, H);
    if ("pad_s" in blur) checkNumber(blur.pad_s, `${field}.pad_s`);
    checkDetector(blur.detect, `${field}.detect`, W, H);
  }
}

// ------------------------------------------------------------------- detection

async function probeSize(file: string, runner: Runner): Promise<[W: number, H: number]> {
  const result = await runner([
    "ffprobe", "-v", "error", "-select_streams", "v:0", "-show_entries", "stream=width,height", "-of", "json", file,
  ]);
  const failure = `ffprobe failed on ${file}`;
  if (result.code !== 0) throw new Error(failure);
  const { streams } = JSON.parse(result.stdout.toString("utf8")) as { streams?: Array<{ width: number; height: number }> };
  if (!streams?.[0]) throw new Error(`${failure}: no video stream`);
  return [streams[0].width, streams[0].height];
}

/** Per-frame share of pixels within `tol` of `rgb` from a packed rgb24 stream. */
function matchRatios(raw: Buffer, pixels: number, [r, g, b]: Detector["rgb"], tol: number): number[] {
  const size = pixels * 3;
  const ratios: number[] = [];
  for (let start = 0; start + size <= raw.length; start += size) {
    let hits = 0;
    for (let i = start; i < start + size; i += 3) {
      if (Math.abs(raw[i] - r) <= tol && Math.abs(raw[i + 1] - g) <= tol && Math.abs(raw[i + 2] - b) <= tol) hits++;
    }
    ratios.push(hits / pixels);
  }
  return ratios;
}

function wholePixels(box: Box): Box {
  return { x: Math.trunc(box.x), y: Math.trunc(box.y), w: Math.trunc(box.w), h: Math.trunc(box.h) };
}

/** Match ratio every 0.25 s of source time over the trimmed range, from one ffmpeg rawvideo pass. */
async function detectSamples(file: string, detect: Detector, trim: TimeRange | undefined, runner: Runner): Promise<Sample[]> {
  const { x, y, w, h } = wholePixels(detect);
  const start = trim?.from ?? 0;
  const result = await runner([
    "ffmpeg", "-v", "error", "-ss", formatNumber(start), ...(trim ? ["-to", formatNumber(trim.to)] : []),
    "-i", file, "-vf", `fps=${SAMPLE_FPS},crop=${w}:${h}:${x}:${y}`, "-f", "rawvideo", "-pix_fmt", "rgb24", "-",
  ]);
  if (result.code !== 0) throw new Error(`detection pass failed: ${errorTail(result, 300)}`);
  return matchRatios(result.stdout, w * h, detect.rgb, detect.tol).map((ratio, i) => [roundTo3(start + i * STEP), ratio]);
}

/** Active samples -> merged [first - pad, last + pad] windows (source time, clamped at 0). */
export function resolveWindows(samples: readonly Sample[], minRatio: number, padS: number): Window[] {
  const windows: Window[] = [];
  for (const [time, ratio] of samples) {
    if (ratio < minRatio) continue;
    const start = Math.max(0, time - padS);
    const last = windows.at(-1);
    if (last && start <= last[1] + STEP) last[1] = time + padS;
    else windows.push([start, time + padS]);
  }
  return windows.map(([start, end]) => [roundTo3(start), roundTo3(end)]);
}

// ----------------------------------------------------------------------- graph

/** ffmpeg `enable` expression for source-time windows, on the trimmed timeline; "" when none is left. */
function enableExpression(windows: readonly Window[], trim: TimeRange | undefined): string {
  const shift = trim?.from ?? 0;
  const length = trim ? trim.to - shift : Number.POSITIVE_INFINITY;
  return windows
    .map(([start, end]): Window => [Math.max(0, start - shift), Math.min(end - shift, length)])
    .filter(([start, end]) => end > start)
    .map(([start, end]) => `between(t,${formatNumber(start)},${formatNumber(end)})`)
    .join("+");
}

/** filter_complex string ending in `[out]`. Order: trim, delogo, blur, crop, setpts, fps. */
export function buildGraph(spec: Spec, windows: ReadonlyArray<readonly Window[]>, W: number, H: number): string {
  const { trim, crop = {} } = spec;
  const base: string[] = [];
  if (trim) base.push(`trim=start=${formatNumber(trim.from)}:end=${formatNumber(trim.to)}`, "setpts=PTS-STARTPTS");
  for (const logo of spec.delogo ?? []) {
    const enable = enableExpression([[logo.from, logo.to]], trim);
    const { x, y, w, h } = wholePixels(logo);
    if (enable) base.push(`delogo=x=${x}:y=${y}:w=${w}:h=${h}:enable='${enable}'`);
  }

  const graph = [`[0:v]${base.join(",") || "null"}[v0]`];
  let current = "[v0]";
  for (const [i, blur] of (spec.blur_when ?? []).entries()) {
    const enable = enableExpression(windows[i], trim);
    if (!enable) continue;
    const { x, y, w, h } = wholePixels(blur);
    const radius = Math.max(1, Math.min(20, Math.floor(Math.min(w, h) / 4)));
    graph.push(
      `${current}split[m${i}][s${i}];[s${i}]crop=${w}:${h}:${x}:${y},boxblur=${radius}:3[k${i}];` +
        `[m${i}][k${i}]overlay=${x}:${y}:enable='${enable}'[b${i}]`,
    );
    current = `[b${i}]`;
  }

  const tail: string[] = [];
  const [top, bottom, left, right] = [crop.top, crop.bottom, crop.left, crop.right].map((side) => Math.trunc(side ?? 0));
  if (top || bottom || left || right) {
    const width = W - left - right;
    const height = H - top - bottom;
    tail.push(`crop=${width - (width % 2)}:${height - (height % 2)}:${left}:${top}`);
  }
  tail.push(`setpts=PTS/${formatNumber(spec.speed ?? 1)}`, `fps=${formatNumber(spec.fps ?? DEFAULT_FPS)}`, "format=yuv420p");
  graph.push(`${current}${tail.join(",")}[out]`);
  return graph.join(";");
}

// ------------------------------------------------------------------------ main

interface Options {
  input: string;
  output: string;
  spec: string;
  crf: number;
  dryRun: boolean;
  strict: boolean;
}

async function encode({ input, output, crf }: Options, graph: string, runner: Runner): Promise<void> {
  const partial = `${output}.partial`;
  const format = path.extname(output).toLowerCase() === ".mov" ? "mov" : "mp4";
  try {
    const result = await runner([
      "ffmpeg", "-v", "error", "-y", "-i", input, "-filter_complex", graph, "-map", "[out]", "-an",
      "-c:v", "libx264", "-crf", String(crf), "-preset", "medium", "-movflags", "+faststart", "-f", format, partial,
    ]);
    if (result.code !== 0) throw new Error(`ffmpeg failed: ${errorTail(result, 400)}`);
    fs.renameSync(partial, output);
  } finally {
    fs.rmSync(partial, { force: true });
  }
}

async function redact(options: Options, spec: unknown, runner: Runner): Promise<number> {
  const [W, H] = await probeSize(options.input, runner);
  try {
    validate(spec, W, H);
  } catch (error) {
    if (!(error instanceof SpecError)) throw error;
    console.error(`invalid spec: ${error.message}`);
    return 2;
  }

  const windows: Window[][] = [];
  for (const [i, { detect, pad_s = DEFAULT_PAD_S }] of (spec.blur_when ?? []).entries()) {
    const samples = await detectSamples(options.input, detect, spec.trim, runner);
    const active = resolveWindows(samples, detect.min_ratio, pad_s);
    if (active.length === 0) {
      const message = `blur_when[${i}]: detector never active (rgb ${show(detect.rgb)}, min_ratio ${detect.min_ratio})`;
      if (options.strict) {
        console.error(`error: ${message}`);
        return 3;
      }
      console.error(`warning: ${message}; nothing blurred for this entry`);
    }
    windows.push(active);
  }

  const graph = buildGraph(spec, windows, W, H);
  if (options.dryRun) {
    const named = Object.fromEntries(windows.map((active, i) => [`blur_when[${i}]`, active]));
    console.log(JSON.stringify({ windows: named, graph }, null, 1));
    return 0;
  }
  await encode(options, graph, runner);
  console.log(`-> ${options.output}`);
  return 0;
}

/** Command-line options, or null when help was asked for. Throws on a usage error. */
function parseOptions(argv: string[]): Options | null {
  const { values, positionals } = parseArgs({
    args: argv,
    allowPositionals: true,
    options: {
      spec: { type: "string" },
      crf: { type: "string", default: "16" },
      "dry-run": { type: "boolean", default: false },
      strict: { type: "boolean", default: false },
      help: { type: "boolean", short: "h", default: false },
    },
  });
  if (values.help) return null;
  if (positionals.length !== 2) throw new Error("expected an input and an output file");
  if (values.spec === undefined) throw new Error("--spec is required");
  if (!/^[+-]?\d+$/.test(values.crf)) throw new Error(`--crf must be a whole number, got ${show(values.crf)}`);
  const [input, output] = positionals;
  return { input, output, spec: values.spec, crf: Number(values.crf), dryRun: values["dry-run"], strict: values.strict };
}

const messageOf = (error: unknown): string => (error instanceof Error ? error.message : String(error));

/** Exit codes: 0 done, 1 failure, 2 bad usage or spec, 3 a detector never fired under --strict. */
export async function main(argv: string[], runner: Runner = runProcess): Promise<number> {
  let options: Options | null;
  try {
    options = parseOptions(argv);
  } catch (error) {
    console.error(`${USAGE}\nerror: ${messageOf(error)}`);
    return 2;
  }
  if (!options) {
    console.log(USAGE);
    return 0;
  }
  if (!fs.statSync(options.input, { throwIfNoEntry: false })?.isFile()) {
    console.error(`error: input not found: ${options.input}`);
    return 1;
  }
  let spec: unknown;
  try {
    spec = JSON.parse(fs.readFileSync(options.spec, "utf8"));
  } catch (error) {
    console.error(`error: cannot read spec ${options.spec}: ${messageOf(error)}`);
    return 2;
  }
  try {
    return await redact(options, spec, runner);
  } catch (error) {
    if (error instanceof InterruptedError) throw error;
    console.error(`error: ${messageOf(error)}`);
    return 1;
  }
}

/** Runs from the command line. SIGINT and SIGTERM stop ffmpeg and clean up before the script exits. */
async function runFromCommandLine(): Promise<void> {
  const controller = new AbortController();
  let interruptCode = 1;
  for (const [signal, code] of [["SIGINT", 130], ["SIGTERM", 143]] as const) {
    process.on(signal, () => {
      if (!controller.signal.aborted) interruptCode = code;
      controller.abort();
    });
  }
  try {
    process.exitCode = await main(process.argv.slice(2), (argv) => runProcess(argv, { signal: controller.signal }));
  } catch (error) {
    if (!(error instanceof InterruptedError)) throw error;
    process.exitCode = interruptCode;
  }
}

// Real paths, so a direct run is recognised behind a symlinked install too.
if (process.argv[1] && fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(import.meta.url))) {
  void runFromCommandLine();
}
