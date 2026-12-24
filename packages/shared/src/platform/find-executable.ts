/**
 * Look a command up in a list of folders, without starting a process.
 * (`ToolResolver.which` runs `which` / `where` against the whole PATH.)
 * See change: bundle-agent-cli-tools.
 */
import { accessSync, constants, statSync } from "node:fs";
import path from "node:path";

function isRunnable(file: string): boolean {
  if (!statSync(file, { throwIfNoEntry: false })?.isFile()) return false;
  try {
    accessSync(file, constants.X_OK); // Windows: existence only; the extension decides
    return true;
  } catch {
    return false;
  }
}

/** First runnable `name` in `dirs`, or null. Windows adds the executable extensions of PATHEXT. */
export function findExecutable(name: string, dirs: readonly string[]): string | null {
  const suffixes = process.platform === "win32" ? (process.env.PATHEXT || ".COM;.EXE;.BAT;.CMD").split(";").filter(Boolean) : [""];
  for (const dir of dirs) {
    for (const suffix of suffixes) {
      const file = path.join(dir, name + suffix);
      if (isRunnable(file)) return file;
    }
  }
  return null;
}
