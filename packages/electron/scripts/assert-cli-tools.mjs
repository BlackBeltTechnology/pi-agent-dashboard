/**
 * GO/NO-GO for the bundled agent CLI tools, run on `resources/tools/` after the
 * download and again on the packaged app.
 *
 *   node assert-cli-tools.mjs <toolsDir> --platform <p> --arch <a> [--app <path.app>] [--must-run]
 *
 * Checks: every executable and licence text is there and nothing else is in
 * bin/; the manifest matches the pins; each executable's own header names the
 * target; on macOS the declared minimum is not above the app's; the reported
 * version equals the pin when this machine can run the target. `--app` (signed
 * macOS builds) also verifies each executable's signature and that its team is
 * the app's. `--must-run` fails where the version check would be skipped.
 *
 * The hashes in manifest.json are NOT compared here: macOS signing rewrites the
 * packaged files.
 *
 * See change: bundle-agent-cli-tools (design D5).
 */
import { spawnSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { isDeepStrictEqual, parseArgs } from "node:util";
import {
  executableNames,
  executablePaths,
  licensePaths,
  PINS_FILE,
  pinnedManifest,
  readPins,
} from "./lib/cli-tools.mjs";
import { extractMinosValues, MACOS_FLOOR_MARKETING } from "./macos-floor.mjs";

const MACHO_CPU = { 0x0100000c: "arm64", 0x01000007: "x64" };
const ELF_MACHINE = { 0xb7: "arm64", 0x3e: "x64" };
const PE_MACHINE = { 0xaa64: "arm64", 0x8664: "x64" };

/** `<platform>-<arch>` from an executable's own header, or "unknown". */
export function readExecutableTarget(buf) {
  const name = (platform, arch) => `${platform}-${arch ?? "unknown"}`;
  if (buf.length >= 8 && buf.readUInt32LE(0) === 0xfeedfacf) return name("darwin", MACHO_CPU[buf.readUInt32LE(4)]);
  if (buf.length >= 20 && buf.readUInt32BE(0) === 0x7f454c46) return name("linux", ELF_MACHINE[buf.readUInt16LE(18)]);
  if (buf.length >= 64 && buf.toString("latin1", 0, 2) === "MZ") {
    const pe = buf.readUInt32LE(0x3c);
    if (buf.length >= pe + 6 && buf.toString("latin1", pe, pe + 4) === "PE\0\0") {
      return name("win32", PE_MACHINE[buf.readUInt16LE(pe + 4)]);
    }
  }
  return "unknown";
}

/** Problem text when a tool needs a newer macOS than the app, or does not say; else null. */
export function macosMinimumProblem(tool, minimums, floor = MACOS_FLOOR_MARKETING) {
  if (minimums.length === 0) return `${tool}: cannot read its minimum macOS version`;
  const parse = (v) => v.split(".").map(Number);
  const [floorMajor, floorMinor = 0] = parse(floor);
  const above = minimums.find((value) => {
    const [major, minor = 0] = parse(value);
    // `!(<=)` so that a value that is not a number counts as above.
    return !(major < floorMajor || (major === floorMajor && minor <= floorMinor));
  });
  return above === undefined ? null : `${tool}: needs macOS ${above}, the app supports ${floor}`;
}

function run(command, args) {
  const r = spawnSync(command, args, { encoding: "utf8", timeout: 60_000, maxBuffer: 16 * 1024 * 1024 });
  return { ok: r.status === 0, out: `${r.stdout ?? ""}${r.stderr ?? ""}${r.error ? r.error.message : ""}` };
}

/** Same platform and architecture, or macOS running the other one (Rosetta, or a Rosetta node). */
function canExecute(platform, arch) {
  if (platform !== process.platform) return false;
  if (arch === process.arch) return true;
  return platform === "darwin" && run("arch", [arch === "x64" ? "-x86_64" : "-arm64", "/usr/bin/true"]).ok;
}

function teamOf(runCommand, target) {
  return /^TeamIdentifier=(.+)$/m.exec(runCommand("codesign", ["-dv", "--verbose=2", target]).out)?.[1];
}

function isFilled(file) {
  return existsSync(file) && statSync(file).size > 0;
}

function manifestProblem(toolsDir, pinned) {
  try {
    const { files: _files, ...recorded } = JSON.parse(readFileSync(path.join(toolsDir, "manifest.json"), "utf8"));
    return isDeepStrictEqual(recorded, pinned) ? null : "manifest.json does not match _cli-tools.json for this target";
  } catch (err) {
    return `manifest.json is unreadable: ${err.message}`;
  }
}

/** What is missing from the folder, or does not belong there. */
function folderProblems(toolsDir, pins, platform, arch) {
  const tools = Object.entries(pins);
  const required = tools.flatMap(([id, tool]) => [...executablePaths(tool, platform), ...licensePaths(id, tool)]);
  const problems = required.filter((rel) => !isFilled(path.join(toolsDir, rel))).map((rel) => `missing or empty: ${rel}`);

  const expected = tools.flatMap(([, tool]) => executableNames(tool, platform));
  const binDir = path.join(toolsDir, "bin");
  const present = existsSync(binDir) ? readdirSync(binDir) : [];
  problems.push(...present.filter((file) => !expected.includes(file)).map((file) => `unexpected file: bin/${file}`));

  const manifest = manifestProblem(toolsDir, pinnedManifest(pins, platform, arch));
  return manifest ? [...problems, manifest] : problems;
}

function minimumProblems(name, file, runCommand) {
  const { ok, out } = runCommand("otool", ["-l", file]);
  const problem = macosMinimumProblem(name, ok ? extractMinosValues(out) : []);
  return problem ? [problem] : [];
}

function signatureProblems(name, file, appTeam, runCommand) {
  const problems = [];
  const verify = runCommand("codesign", ["--verify", "--strict", file]);
  if (!verify.ok) problems.push(`${name}: signature does not verify: ${verify.out.trim().split("\n")[0]}`);
  const team = teamOf(runCommand, file);
  if (team !== appTeam) problems.push(`${name}: signed by team ${team ?? "none"}, the app by ${appTeam ?? "none"}`);
  return problems;
}

function checkVersions(executables, runCommand) {
  const problems = [];
  const notes = [];
  for (const { name, file, version } of executables) {
    const { ok, out } = runCommand(file, ["--version"]);
    const reported = ok ? /\d+\.\d+\.\d+/.exec(out)?.[0] : undefined;
    if (reported === version) notes.push(`${name}: reports ${version}`);
    else problems.push(`${name}: reports ${reported ?? `no version (${out.trim().split("\n")[0]})`}, expected ${version}`);
  }
  return { problems, notes };
}

/** The target cannot run here: worth a note, or a failure with `--must-run`. */
function skippedVersions(executables, target, mustRun) {
  const lines = executables.map(({ name }) => `${name}: version check skipped (${target} cannot run on this machine)`);
  return mustRun ? { problems: lines, notes: [] } : { problems: [], notes: lines };
}

/** Everything the file itself can tell, except its version. */
function binaryProblems({ file, name }, { platform, target, app, appTeam, runCommand }) {
  const found = readExecutableTarget(readFileSync(file));
  if (found !== target) return [`${name}: built for ${found}, expected ${target}`];
  return [
    ...(platform === "darwin" ? minimumProblems(name, file, runCommand) : []),
    ...(app ? signatureProblems(name, file, appTeam, runCommand) : []),
  ];
}

/** The executables present, with their file and pinned version. */
function presentExecutables(toolsDir, pins, platform) {
  return Object.values(pins)
    .flatMap((tool) =>
      executablePaths(tool, platform).map((rel, i) => ({
        file: path.join(toolsDir, rel),
        name: tool.executables[i],
        version: tool.version,
      })),
    )
    .filter((e) => isFilled(e.file));
}

/** @returns {{ problems: string[], notes: string[] }} */
function checkCliTools({ toolsDir, platform, arch, app, mustRun, pins, deps = {} }) {
  const runCommand = deps.run ?? run;
  const target = `${platform}-${arch}`;
  const problems = folderProblems(toolsDir, pins, platform, arch);
  const notes = [];

  const appTeam = app ? teamOf(runCommand, app) : undefined;
  if (app && (!appTeam || appTeam === "not set")) problems.push(`${app} is not signed with a team identity`);

  const executables = presentExecutables(toolsDir, pins, platform);
  for (const e of executables) problems.push(...binaryProblems(e, { platform, target, app, appTeam, runCommand }));

  const versions = (deps.canExecute ?? canExecute)(platform, arch)
    ? checkVersions(executables, runCommand)
    : skippedVersions(executables, target, mustRun);
  problems.push(...versions.problems);
  notes.push(...versions.notes);
  for (const tool of Object.values(pins)) notes.push(`${tool.name} ${tool.version} (${tool.license}) ${tool.repository}`);
  return { problems, notes };
}

/** CLI entry. Returns the exit code; `overrides` are for tests. */
export function main(argv, { pinsFile = PINS_FILE, deps } = {}) {
  const { positionals, values } = parseArgs({
    args: argv,
    allowPositionals: true,
    options: {
      platform: { type: "string" },
      arch: { type: "string" },
      app: { type: "string" },
      "must-run": { type: "boolean" },
    },
  });
  const { platform, arch, app } = values;
  if (positionals.length !== 1 || !platform || !arch) {
    console.error("usage: assert-cli-tools.mjs <toolsDir> --platform <p> --arch <a> [--app <path.app>] [--must-run]");
    return 2;
  }
  const toolsDir = path.resolve(positionals[0]);
  const mustRun = values["must-run"];
  const { problems, notes } = checkCliTools({ toolsDir, platform, arch, app, mustRun, pins: readPins(pinsFile), deps });
  for (const note of notes) console.log(`  [cli-tools] ${note}`);
  if (problems.length === 0) {
    console.log(`✓ [cli-tools] ${platform}-${arch} complete at ${toolsDir}`);
    return 0;
  }
  console.error(`✗ [cli-tools] ${platform}-${arch} check failed at ${toolsDir}`);
  for (const problem of problems) console.error(`    ${problem}`);
  return 1;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exit(main(process.argv.slice(2)));
}
