/** Atomic create (temp file + rename) and tolerant JSON reads. */
import { lstatSync, mkdirSync, readdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import path from "node:path";

export function writeJsonAtomic(file: string, value: unknown): void {
  mkdirSync(path.dirname(file), { recursive: true });
  const tmp = path.join(path.dirname(file), `.${path.basename(file)}.tmp-${process.pid}-${Math.random().toString(36).slice(2)}`);
  writeFileSync(tmp, `${JSON.stringify(value, null, 2)}\n`);
  renameSync(tmp, file);
}

export function readJson<T>(file: string): T | undefined {
  try {
    return JSON.parse(readFileSync(file, "utf8")) as T;
  } catch {
    return undefined;
  }
}

/** Largest record a valid field set can produce is well below this. */
const MAX_RECORD_BYTES = 256 * 1024;

/**
 * Read a file a repository can bring along: a regular file of bounded size only. A symlink could point to a
 * device, and a synchronous read of `/dev/zero` never returns.
 */
export function readRecord(file: string): unknown {
  try {
    const st = lstatSync(file);
    return st.isFile() && st.size <= MAX_RECORD_BYTES ? readJson<unknown>(file) : undefined;
  } catch {
    return undefined;
  }
}

/** `*.json` files of a dir (sorted by name), [] when absent. */
export function listJson(dir: string): string[] {
  try {
    return readdirSync(dir)
      .filter((n) => n.endsWith(".json") && !n.startsWith("."))
      .sort()
      .map((n) => path.join(dir, n));
  } catch {
    return [];
  }
}
