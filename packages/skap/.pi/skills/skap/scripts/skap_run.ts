/**
 * Run a skap CLI command and return one JSON line.
 *
 *   npx --yes tsx skap_run.ts check  chair.asset.js [--max-tris 8000]
 *   npx --yes tsx skap_run.ts render chair.asset.js --views front,right,top,iso
 *   npx --yes tsx skap_run.ts export chair.asset.js --format glb|stl|module|obj
 *   npx --yes tsx skap_run.ts <any skap subcommand and flags>
 *
 * Prints SKAP_RESULT {"ok","status","cmd","paths":[...],"tris","lines":[last output lines],"error"}.
 * ok = exit 0 AND (for check) status != broken AND (for export stl of a 'part') not "not watertight".
 * Locates skap via $SKAP_BIN, `skap` on PATH, or ~/.cache/pi-skap/bin/skap.js (run setup_skap.sh first).
 * Runs with cwd = the asset's folder so .skap/renders and exports/ land beside the asset.
 * $SKAP_CLI_TIMEOUT = seconds before skap is killed (default 300).
 *
 * Node built-ins only: `npx tsx` does not install a skill's dependencies.
 */
import { spawn } from "node:child_process";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { fileURLToPath } from "node:url";

interface SkapResult {
  ok: boolean;
  status: string | null;
  cmd: string[];
  paths: string[];
  tris: number | null;
  lines: string[];
  error: string | null;
}

/** Longest delay a Node timer accepts; a larger one would fire at once. */
const MAX_TIMER_MS = 2 ** 31 - 1;

function isExecutableFile(file: string): boolean {
  try {
    fs.accessSync(file, fs.constants.X_OK);
    return fs.statSync(file).isFile();
  } catch {
    return false;
  }
}

/** Command and leading arguments that start skap, or null when it is not installed. */
function findSkap(): string[] | null {
  if (process.env.SKAP_BIN) return [process.execPath, process.env.SKAP_BIN];
  const name = process.platform === "win32" ? "skap.exe" : "skap";
  // An empty entry in PATH stands for the current folder, an empty PATH for none.
  const folders = process.env.PATH ? process.env.PATH.split(path.delimiter) : [];
  const onPath = folders.map((dir) => path.resolve(dir, name)).find(isExecutableFile);
  if (onPath) return [onPath];
  const cached = path.join(os.homedir(), ".cache", "pi-skap", "bin", "skap.js");
  return fs.existsSync(cached) ? [process.execPath, cached] : null;
}

/** Absolute path with symlinks resolved. A missing asset keeps its name, so skap can report it. */
function realAssetPath(asset: string): string {
  try {
    return fs.realpathSync.native(asset);
  } catch {
    try {
      return path.join(fs.realpathSync.native(path.dirname(asset)), path.basename(asset));
    } catch {
      return path.resolve(asset);
    }
  }
}

function wholeNumber(name: string, text: string | undefined): number {
  if (text === undefined || !/^[+-]?\d+$/.test(text)) {
    throw new Error(`${name} needs a whole number, got ${text === undefined ? "nothing" : JSON.stringify(text)}`);
  }
  return Number(text);
}

/** Runs the command to its end; resolves with its exit code and stdout followed by stderr. */
function run(argv: string[], cwd: string | undefined, timeoutS: number): Promise<{ code: number | null; output: string }> {
  return new Promise((resolve, reject) => {
    const child = spawn(argv[0], argv.slice(1), { cwd, stdio: ["inherit", "pipe", "pipe"], windowsHide: true });
    const stdout: Buffer[] = [];
    const stderr: Buffer[] = [];
    child.stdout.on("data", (chunk: Buffer) => stdout.push(chunk));
    child.stderr.on("data", (chunk: Buffer) => stderr.push(chunk));
    const timer = setTimeout(
      () => {
        child.kill("SIGKILL");
        // A surviving grandchild (skap's Chromium) can hold the pipes open.
        child.stdout.destroy();
        child.stderr.destroy();
        reject(new Error(`skap timed out after ${timeoutS} s`));
      },
      Math.min(timeoutS * 1000, MAX_TIMER_MS),
    );
    child.on("error", (error) => {
      clearTimeout(timer);
      reject(new Error(`skap could not be started: ${error.message}`));
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      resolve({ code, output: Buffer.concat(stdout).toString("utf8") + Buffer.concat(stderr).toString("utf8") });
    });
  });
}

function gateError(code: number | null, subcommand: string, output: string, result: SkapResult, maxTris: number | null): string | null {
  if (code !== 0) return output.slice(-600);
  if (result.status === "broken") return "asset status broken";
  if (subcommand === "export" && /not watertight|open edges/i.test(output)) return "export not watertight";
  if (maxTris !== null && result.tris !== null && result.tris > maxTris) return `tris ${result.tris} > max ${maxTris}`;
  return null;
}

async function runInto(result: SkapResult, args: string[], maxTris: number | null): Promise<void> {
  const skap = findSkap();
  if (!skap) throw new Error("skap not installed: run scripts/setup_skap.sh");
  if (args.length === 0) throw new Error("no subcommand");
  const timeoutS = wholeNumber("SKAP_CLI_TIMEOUT", process.env.SKAP_CLI_TIMEOUT ?? "300");

  const asset = args.slice(1).find((arg) => arg.endsWith(".asset.js"));
  const assetPath = asset === undefined ? undefined : realAssetPath(asset);
  const skapArgs = assetPath === undefined ? args : args.map((arg) => (arg === asset ? assetPath : arg));
  const { code, output: raw } = await run([...skap, ...skapArgs], assetPath && path.dirname(assetPath), timeoutS);

  // Progress updates end in a lone CR; each counts as a line.
  const output = raw.replace(/\r\n?/g, "\n").trim();
  result.lines = output.split(/[\n\v\f\u0085\u2028\u2029]/).filter((line) => !line.includes("THREE."));
  result.lines = output === "" ? [] : result.lines.slice(-12);
  result.status = /^status: (ok|warn|broken)/m.exec(output)?.[1] ?? null;
  const tris = /(\d[\d,]*) tris/.exec(output)?.[1];
  result.tris = tris === undefined ? null : Number(tris.replaceAll(",", ""));
  result.paths = [...output.matchAll(/(\S+\.(?:png|glb|stl|obj|mp4|js|json))\b/g)].map((match) => match[1]);
  result.error = gateError(code, args[0], output, result, maxTris);
  result.ok = result.error === null;
}

/** Runs one skap command. Every failure is reported in the result, never thrown. */
export async function runSkap(argv: string[]): Promise<SkapResult> {
  const args = [...argv];
  const flag = args.indexOf("--max-tris");
  const maxTrisText = flag === -1 ? undefined : args.splice(flag, 2)[1];
  const result: SkapResult = { ok: false, status: null, cmd: args.slice(0, 1), paths: [], tris: null, lines: [], error: null };
  try {
    await runInto(result, args, flag === -1 ? null : wholeNumber("--max-tris", maxTrisText));
  } catch (error) {
    result.error = error instanceof Error ? error.message : String(error);
  }
  return result;
}

// Real paths, so a direct run is recognised behind a symlinked install too.
if (process.argv[1] && fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(import.meta.url))) {
  void runSkap(process.argv.slice(2)).then((result) => {
    process.stdout.write(`SKAP_RESULT ${JSON.stringify(result)}\n`);
    process.exitCode = result.ok ? 0 : 1;
  });
}
