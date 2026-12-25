/**
 * grep-tui-surface.ts — augment-mode prelude.
 *
 * Emits a deterministic JSON list of TUI/extension-UI/banned callsites in the
 * current working directory. Re-running on the same source tree produces
 * identical output.
 *
 *   npx --yes tsx grep-tui-surface.ts
 *
 * Output:
 *   { "callsites": [ { file, line, callsite, category }, ... ] }
 *
 * Categories:
 *   tui-prompt    — ctx.ui.{select,input,confirm,editor,multiselect}
 *   tui-custom    — ctx.ui.custom
 *   tool-register — pi.registerTool
 *   extension-ui  — registerExtensionUI / pi.events.emit("ui:list-modules"
 *   banned        — ctx.fork / pi.newSession / ctx.switchSession
 *                    (session-replacement; banned in dashboard sessions)
 *
 * Node built-ins only: `npx tsx` does not install a skill's dependencies.
 */
import * as fs from "node:fs";
import * as path from "node:path";
import { fileURLToPath } from "node:url";

interface Callsite {
  file: string;
  line: number;
  callsite: string;
  category: string;
}

// `\b` would accept a name that goes on with a non-ASCII letter.
const PATTERNS: ReadonlyArray<readonly [category: string, regex: RegExp]> = [
  ["tui-prompt", /ctx\.ui\.(?:select|input|confirm|editor|multiselect)(?![\p{L}\p{N}_])/u],
  ["tui-custom", /ctx\.ui\.custom(?![\p{L}\p{N}_])/u],
  ["tool-register", /pi\.registerTool(?![\p{L}\p{N}_])/u],
  ["extension-ui", /registerExtensionUI(?![\p{L}\p{N}_])|pi\.events\.emit\("ui:list-modules"/u],
  ["banned", /ctx\.fork\(|pi\.newSession\(|ctx\.switchSession\(/],
];

const EXTENSIONS = new Set([".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs", ".cts", ".mts"]);
const SKIP_DIRS = new Set(["node_modules", "dist", ".git", "build", "out", "coverage", ".next", ".turbo", ".pi"]);

/** Source files below `dir`. A symlinked file is listed; a symlinked folder is not entered. */
function* sourceFiles(dir: string): Generator<string> {
  let entries: fs.Dirent[];
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return; // unreadable folder
  }
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (!SKIP_DIRS.has(entry.name)) yield* sourceFiles(full);
    } else if (EXTENSIONS.has(path.extname(entry.name))) {
      yield full;
    }
  }
}

function readText(file: string): string {
  try {
    return fs.readFileSync(file, "utf8");
  } catch {
    return ""; // unreadable, a dangling symlink, or a symlink to a folder
  }
}

const compare = (a: string | number, b: string | number): number => (a < b ? -1 : a > b ? 1 : 0);

export function findCallsites(root: string): Callsite[] {
  const callsites: Callsite[] = [];
  for (const full of sourceFiles(root)) {
    const file = path.relative(root, full);
    // A lone CR is a line break too.
    for (const [index, callsite] of readText(full).split(/\r\n|\r|\n/).entries()) {
      for (const [category, regex] of PATTERNS) {
        // Multiple categories per line are possible.
        if (regex.test(callsite)) callsites.push({ file, line: index + 1, callsite, category });
      }
    }
  }
  return callsites.sort((a, b) => compare(a.file, b.file) || compare(a.line, b.line) || compare(a.category, b.category));
}

// Real paths, so a direct run is recognised behind a symlinked install too.
if (process.argv[1] && fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(import.meta.url))) {
  process.stdout.write(`${JSON.stringify({ callsites: findCallsites(process.cwd()) })}\n`);
}
