/**
 * footage-redaction's redact.ts: its functions with an injected runner, and its command line with a fake and a real
 * ffmpeg. The real encode needs ffmpeg; CI installs it for this file and fails when the case is skipped
 * (scripts/test-selection/env-gated.json).
 */
import { spawn, spawnSync } from "node:child_process";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import { findOnPath } from "@blackbelt-technology/pi-dashboard-shared/test-support/run-pytest.js";
import {
  installLayouts,
  runSkillScript,
  TSX_CLI,
  writeFakeCommand,
} from "@blackbelt-technology/pi-dashboard-shared/test-support/run-skill-script.js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  buildGraph,
  formatNumber,
  main,
  type Runner,
  resolveWindows,
  runProcess,
  SpecError,
  validate,
} from "../../.pi/skills/footage-redaction/scripts/redact.js";

const PACKAGE_DIR = fileURLToPath(new URL("../..", import.meta.url));
const SCRIPT = ".pi/skills/footage-redaction/scripts/redact.ts";
const SCRIPT_PATH = path.join(PACKAGE_DIR, SCRIPT);
const HAS_FFMPEG = findOnPath("ffmpeg") !== null && findOnPath("ffprobe") !== null;
const [W, H] = [1920, 1080];
const NAVY = [0, 0, 128];

let tmp: string;
let stdout: string[];
let stderr: string[];
beforeEach(() => {
  tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "footage-redaction-")));
  stdout = [];
  stderr = [];
  vi.spyOn(console, "log").mockImplementation((line) => void stdout.push(String(line)));
  vi.spyOn(console, "error").mockImplementation((line) => void stderr.push(String(line)));
});
afterEach(() => {
  vi.restoreAllMocks();
  fs.rmSync(tmp, { recursive: true, force: true });
});

const blurEntry = (detect: Record<string, unknown> = {}) => ({
  x: 100,
  y: 300,
  w: 400,
  h: 200,
  pad_s: 0.25,
  detect: { x: 1400, y: 500, w: 40, h: 20, rgb: NAVY, tol: 40, min_ratio: 0.5, ...detect },
});

const at = (name: string) => path.join(tmp, name);

function writeSpec(spec: unknown): string {
  fs.writeFileSync(at("redact.json"), JSON.stringify(spec));
  return at("redact.json");
}

function writeInput(name = "in.mp4"): string {
  fs.writeFileSync(at(name), "x");
  return at(name);
}

/** Answers ffprobe with a frame size and the detection pass with 24 synthetic rgb24 frames. */
function fakeRunner({ active = [] as number[], encodeCode = 0 } = {}) {
  const calls: string[][] = [];
  const runner: Runner = async (argv) => {
    calls.push(argv);
    const answer = (out: Buffer | string, code = 0) => ({ code, stdout: Buffer.from(out), stderr: Buffer.from("boom") });
    if (argv[0] === "ffprobe") return answer(JSON.stringify({ streams: [{ width: W, height: H }] }));
    if (argv.includes("rawvideo")) {
      const [w, h] = argv[argv.indexOf("-vf") + 1].split("crop=")[1].split(":").map(Number);
      const frame = (i: number) => (active.includes(i) ? Buffer.alloc(w * h * 3, Buffer.from(NAVY)) : Buffer.alloc(w * h * 3, 0x80));
      return answer(Buffer.concat(Array.from({ length: 24 }, (_, i) => frame(i))));
    }
    fs.writeFileSync(argv.at(-1) as string, "an mp4"); // ffmpeg writes <out>.partial
    return answer("", encodeCode);
  };
  return { runner, calls, encodes: () => calls.filter((argv) => argv.includes("-filter_complex")) };
}

describe("spec validation (E14)", () => {
  const validSpec = () => ({
    crop: { top: 100 },
    delogo: [{ x: 1720, y: 50, w: 200, h: 60, from: 1, to: 2 }],
    blur_when: [blurEntry()],
    trim: { from: 0, to: 5 },
    speed: 1,
  });

  function specWith(dotted: string, value: unknown) {
    const spec = validSpec();
    const keys = dotted.split(".");
    const last = keys.pop() as string;
    const parent = keys.reduce<any>((node, key) => node[key], spec);
    parent[last] = value;
    return spec;
  }

  function rejectedField(spec: unknown): string {
    try {
      validate(spec, W, H);
    } catch (error) {
      if (error instanceof SpecError) return error.field;
      throw error;
    }
    return "accepted";
  }

  it.each([
    ["blur_when.0.detect.min_ratio", 0.01],
    ["blur_when.0.detect.min_ratio", 1],
    ["blur_when.0.detect.tol", 0],
    ["blur_when.0.detect.tol", 255],
    ["delogo.0.x", 1720], // x + w = 1920
  ])("accepts %s = %s", (dotted, value) => {
    expect(rejectedField(specWith(dotted, value))).toBe("accepted");
  });

  it.each([
    ["blur_when.0.detect.min_ratio", 0, "blur_when[0].detect.min_ratio"],
    ["blur_when.0.detect.min_ratio", 1.5, "blur_when[0].detect.min_ratio"],
    ["blur_when.0.detect.tol", -1, "blur_when[0].detect.tol"],
    ["blur_when.0.detect.tol", 256, "blur_when[0].detect.tol"],
    ["blur_when.0.detect.rgb", [0, 0, 256], "blur_when[0].detect.rgb"],
    ["blur_when.0.detect.rgb", [1.5, 0, 0], "blur_when[0].detect.rgb"],
    ["blur_when.0.detect", undefined, "blur_when[0].detect"],
    ["blur_when.0.detect.w", 0.5, "blur_when[0].detect"], // no whole pixel to compare
    ["blur_when.0.pad_s", null, "blur_when[0].pad_s"],
    ["delogo.0.x", 1721, "delogo[0]"],
    ["delogo.0.to", 1, "delogo[0]"], // from == to
    ["speed", 0, "speed"],
    ["speed", true, "speed"],
    ["trim.to", Number.NaN, "trim.to"],
    ["crop.top", 1079, "crop"], // leaves a 1 px frame
  ])("rejects %s = %s", (dotted, value, field) => {
    expect(rejectedField(specWith(dotted, value))).toBe(field);
  });

  it.each([
    [{ trim: 5 }, "trim"],
    [{ crop: [100] }, "crop"],
    [{ delogo: { x: 1 } }, "delogo"],
    [{ delogo: [7] }, "delogo[0]"],
    [{ blur_when: ["x"] }, "blur_when[0]"],
    [[], "spec"],
    [null, "spec"],
  ])("rejects the container %j", (spec, field) => {
    expect(rejectedField(spec)).toBe(field);
  });

  it("an invalid spec exits 2, names the field and encodes nothing", async () => {
    const { runner, encodes } = fakeRunner();
    expect(await main([writeInput(), at("out.mp4"), "--spec", writeSpec(specWith("delogo.0.x", 1721))], runner)).toBe(2);
    expect(stderr.join("\n")).toContain("delogo[0]");
    expect(encodes()).toEqual([]);
  });
});

describe("windows and filter graph", () => {
  it("E15: applies trim, delogo, blur, crop, speed and fps in that order", () => {
    const spec = {
      trim: { from: 10, to: 20 },
      crop: { top: 100 },
      delogo: [{ x: 10, y: 50, w: 100, h: 40, from: 10, to: 20 }],
      blur_when: [blurEntry()],
      fps: 30,
    };
    validate(spec, W, H); // the y=50 box is valid against the uncropped frame
    const graph = buildGraph(spec, [[[12, 14]]], W, H);
    const order = ["trim=", "delogo=", "boxblur", "crop=1920:980", "setpts=PTS/", "fps="].map((part) => graph.indexOf(part));
    expect(order).not.toContain(-1);
    expect(order).toEqual([...order].sort((a, b) => a - b));
    expect(graph).toContain("between(t,2,4)");
    expect(graph).toContain("delogo=x=10:y=50"); // source-frame coordinates, before the crop
  });

  it.each([
    [1000.125, "1000.12"],
    [1000.375, "1000.38"],
    [1234567, "1.23457e+06"],
    [999999.5, "1e+06"],
    [0.00001, "1e-05"],
    [0.0001, "0.0001"],
    [30, "30"],
    [0, "0"],
  ])("E16: formats %d as %s", (value, text) => {
    expect(formatNumber(value)).toBe(text);
  });

  it("E16: rounds a window edge tie to even", () => {
    expect(resolveWindows([[1.0625, 1]], 0.5, 1)[0][0]).toBe(0.062);
  });

  it("E17: merges active samples into one padded window", () => {
    const samples = Array.from({ length: 24 }, (_, i): [number, number] => [i * 0.25, i >= 8 && i <= 16 ? 1 : 0]);
    expect(resolveWindows(samples, 0.5, 0.25)).toEqual([[1.75, 4.25]]);
  });
});

describe("redaction run with an injected runner", () => {
  it("E19: passes shell metacharacters as one literal argument", async () => {
    const input = writeInput("a;touch PWNED $(id).mp4");
    const spec = writeSpec({ blur_when: [blurEntry()] });
    for (const flags of [["--dry-run"], []]) {
      const { runner, calls } = fakeRunner({ active: [10] });
      expect(await main([input, at("o.mp4"), "--spec", spec, ...flags], runner)).toBe(0);
      expect(calls.length).toBeGreaterThan(1);
      for (const argv of calls) expect(argv).toContain(input);
    }
    expect(fs.existsSync(at("PWNED")) || fs.existsSync("PWNED")).toBe(false);
  });

  it("E20: a dry run prints the windows and the graph and writes nothing", async () => {
    const { runner, encodes } = fakeRunner({ active: [8, 9, 10] });
    const spec = writeSpec({ crop: { top: 100 }, blur_when: [blurEntry()] });
    expect(await main([writeInput(), at("out.mp4"), `--spec=${spec}`, "--dry-run"], runner)).toBe(0);
    const printed = JSON.parse(stdout.join("\n"));
    expect(printed.windows).toEqual({ "blur_when[0]": [[1.75, 2.75]] });
    expect(printed.graph).toContain("boxblur");
    expect(encodes()).toEqual([]);
    expect(fs.existsSync(at("out.mp4"))).toBe(false);
  });

  it("X11: a detector that never fires fails under --strict and warns without it", async () => {
    const args = [writeInput(), at("out.mp4"), "--spec", writeSpec({ blur_when: [blurEntry()] })];
    expect(await main([...args, "--strict"], fakeRunner().runner)).toBe(3);
    expect(stderr.join("\n")).toContain("error: blur_when[0]");
    expect(fs.existsSync(at("out.mp4"))).toBe(false);

    const lenient = fakeRunner();
    expect(await main(args, lenient.runner)).toBe(0);
    expect(stderr.join("\n")).toContain("warning: blur_when[0]");
    expect(lenient.encodes()).toHaveLength(1);
    expect(fs.existsSync(at("out.mp4"))).toBe(true);
  });

  it("X12: a failed encode leaves no file behind", async () => {
    const { runner, encodes } = fakeRunner({ encodeCode: 1 });
    expect(await main([writeInput(), at("out.mp4"), "--spec", writeSpec({ crop: { top: 100 } })], runner)).toBe(1);
    expect(encodes()).toHaveLength(1);
    expect(fs.readdirSync(tmp).sort()).toEqual(["in.mp4", "redact.json"]);
  });

  it("X15: a process that outlives its time limit is killed", async () => {
    const pidFile = at("pid");
    const source = `process.on("SIGTERM", () => {}); require("node:fs").writeFileSync(${JSON.stringify(pidFile)}, String(process.pid)); setInterval(() => {}, 1000);`;
    await expect(runProcess([process.execPath, "-e", source], { timeoutMs: 500 })).rejects.toThrow(/timed out after 0\.5s/);
    expect(isAlive(Number(fs.readFileSync(pidFile, "utf8")))).toBe(false);
  });

  it("the time limit also holds when the process has exited but its output is still open", async () => {
    const pidFile = at("pid");
    const source = `const child = require("node:child_process").spawn(process.execPath, ["-e", "setTimeout(() => {}, 10000)"], { stdio: "inherit" });
      require("node:fs").writeFileSync(${JSON.stringify(pidFile)}, String(child.pid)); process.exit(0);`;
    await expect(runProcess([process.execPath, "-e", source], { timeoutMs: 1000 })).rejects.toThrow(/timed out/);
    process.kill(Number(fs.readFileSync(pidFile, "utf8")), "SIGKILL"); // throws when it is gone
  });
});

function isAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

/** Environment whose PATH holds only a fake ffprobe and an ffmpeg running `ffmpegSource` (`args` = its arguments). */
function fakeToolsEnv(ffmpegSource: string): NodeJS.ProcessEnv {
  const bin = at("bin");
  writeFakeCommand(bin, "ffprobe", `console.log(JSON.stringify({ streams: [{ width: ${W}, height: ${H} }] }));`);
  writeFakeCommand(bin, "ffmpeg", `const fs = require("node:fs"); const args = process.argv.slice(2);\n${ffmpegSource}`);
  return { ...process.env, PATH: bin };
}

const WRITE_OUTPUT = 'fs.writeFileSync(args.at(-1), "an mp4");';

describe("redact.ts command line with a fake ffmpeg", () => {
  it("E18: reads detection output beyond 1 MB to its last frame", () => {
    const env = fakeToolsEnv(
      `const frames = Buffer.alloc(24 * 400 * 200 * 3, 0x80); frames.fill(Buffer.from([0, 0, 128]), 23 * 400 * 200 * 3); process.stdout.write(frames);`,
    );
    const spec = writeSpec({ blur_when: [blurEntry({ x: 0, y: 0, w: 400, h: 200 })] });
    const run = runSkillScript(SCRIPT_PATH, [writeInput(), "out.mp4", "--spec", spec, "--dry-run"], { cwd: tmp, env });
    expect(run.status, run.stderr).toBe(0);
    expect(JSON.parse(run.stdout).windows).toEqual({ "blur_when[0]": [[5.5, 6]] });
  });

  it("X13: exit codes for a missing input, a broken spec and wrong options", () => {
    const env = fakeToolsEnv(WRITE_OUTPUT);
    const input = writeInput();
    const spec = writeSpec({});
    fs.writeFileSync(at("broken.json"), "{nope");
    const before = fs.readdirSync(tmp).sort();
    const exitCode = (...args: string[]) => runSkillScript(SCRIPT_PATH, args, { cwd: tmp, env }).status;
    expect(exitCode("missing.mp4", "out.mp4", "--spec", spec)).toBe(1);
    expect(exitCode(input, "out.mp4", "--spec", "broken.json")).toBe(2);
    expect(exitCode(input, "out.mp4")).toBe(2);
    expect(exitCode(input, "out.mp4", "--spec", spec, "--crf", "abc")).toBe(2);
    expect(fs.readdirSync(tmp).sort()).toEqual(before);
  });

  it("X14: SIGINT and SIGTERM stop ffmpeg and leave no file behind", async () => {
    const env = fakeToolsEnv(`
      process.on("SIGTERM", () => {});
      if (!args.includes("rawvideo")) ${WRITE_OUTPUT}
      fs.writeFileSync(process.env.PID_FILE + ".tmp", String(process.pid));
      fs.renameSync(process.env.PID_FILE + ".tmp", process.env.PID_FILE);
      setInterval(() => {}, 1000);`);
    const input = writeInput();
    const specs = { detection: at("detection.json"), encoding: at("encoding.json") };
    fs.writeFileSync(specs.detection, JSON.stringify({ blur_when: [blurEntry()] }));
    fs.writeFileSync(specs.encoding, "{}");

    const interrupt = async (phase: keyof typeof specs, signal: NodeJS.Signals) => {
      const name = `${phase}-${signal}`;
      const pidFile = at(`${name}.pid`);
      const child = spawn(process.execPath, [TSX_CLI, SCRIPT_PATH, input, at(`${name}.mp4`), "--spec", specs[phase]], {
        env: { ...env, PID_FILE: pidFile },
        stdio: "ignore",
      });
      const exit = new Promise<number | null>((resolve) => child.on("exit", resolve));
      await vi.waitFor(() => expect(fs.existsSync(pidFile)).toBe(true), { timeout: 10_000 });
      child.kill(signal);
      const code = await exit; // the fake ffmpeg never ends by itself
      expect(isAlive(Number(fs.readFileSync(pidFile, "utf8"))), name).toBe(false);
      return code;
    };
    const codes = await Promise.all([
      interrupt("detection", "SIGINT"),
      interrupt("encoding", "SIGINT"),
      interrupt("detection", "SIGTERM"),
      interrupt("encoding", "SIGTERM"),
    ]);
    expect(codes).toEqual([130, 130, 143, 143]);
    expect(fs.readdirSync(tmp).filter((name) => /\.mp4(\.partial)?$/.test(name))).toEqual(["in.mp4"]);
  });

  it("X16: encodes from every install layout without Python", () => {
    const env = fakeToolsEnv(WRITE_OUTPUT);
    const input = writeInput();
    const spec = writeSpec({ crop: { top: 100 } });
    for (const [layout, script] of installLayouts(tmp, PACKAGE_DIR, SCRIPT)) {
      const run = runSkillScript(script, [input, "out.mp4", "--spec", spec], { cwd: tmp, env });
      expect(run.status, `${layout}: ${run.stderr}`).toBe(0);
      expect(fs.existsSync(at("out.mp4")), layout).toBe(true);
      fs.rmSync(at("out.mp4"));
    }
  });
});

function ffmpegOutput(command: "ffmpeg" | "ffprobe", args: string[]): Buffer {
  const run = spawnSync(command, ["-v", "error", ...args], { maxBuffer: 64 * 1024 * 1024 });
  expect(run.status, String(run.stderr)).toBe(0);
  return run.stdout;
}

/** Brightness variance inside a box of the frame at `time`. */
function variance(file: string, time: number, frameWidth: number, [x, y, w, h]: number[]): number {
  const frame = ffmpegOutput("ffmpeg", [
    "-ss", String(time), "-i", file, "-frames:v", "1", "-f", "rawvideo", "-pix_fmt", "gray", "-",
  ]);
  const pixels: number[] = [];
  for (let row = y; row < y + h; row++) {
    for (let column = x; column < x + w; column++) pixels.push(frame[row * frameWidth + column]);
  }
  const mean = pixels.reduce((sum, p) => sum + p, 0) / pixels.length;
  return pixels.reduce((sum, p) => sum + (p - mean) ** 2, 0) / pixels.length;
}

describe("redact.ts command line with real ffmpeg", () => {
  it.skipIf(!HAS_FFMPEG)("E21: crops, and blurs only while the detected box is on screen", () => {
    const input = at("src.mp4");
    ffmpegOutput("ffmpeg", [
      "-y", "-f", "lavfi", "-i",
      "nullsrc=s=1920x1080:r=10:d=6,format=yuv444p,geq=lum='random(1)*255':cb=128:cr=128," +
        "drawbox=x=1380:y=480:w=100:h=80:color=0x000080:t=fill:enable='between(t,2,4)'",
      "-c:v", "libx264", "-preset", "ultrafast", "-qp", "0", "-pix_fmt", "yuv444p", input,
    ]);
    const spec = writeSpec({ crop: { top: 100, bottom: 80 }, fps: 10, blur_when: [blurEntry()] });
    const run = runSkillScript(SCRIPT_PATH, [input, "out.mp4", "--spec", spec, "--crf", "18"], { cwd: tmp });
    expect(run.status, run.stderr).toBe(0);

    const output = at("out.mp4");
    const probe = ffmpegOutput("ffprobe", ["-select_streams", "v:0", "-show_entries", "stream=width,height", "-of", "json", output]);
    expect(JSON.parse(String(probe)).streams[0]).toMatchObject({ width: 1920, height: 900 });
    const target = [100, 300 - 100, 400, 200]; // shifted by the 100 px top crop
    const [before, during, after] = [1, 3, 5].map((time) => variance(output, time, 1920, target));
    expect(during).toBeLessThan(before / 4);
    expect(during).toBeLessThan(after / 4);
  }, 120_000);
});
