/**
 * The pipeline trust-store reader/writer — node builtins only, no workspace or package imports, so
 * Electron's main process can carry a byte-equal generated copy (`scripts/sync-vendored.mjs` →
 * `packages/electron/src/lib/vendored/trust-store.ts`, drift-tested). The grant file is
 * `~/.pi/openspec-pipeline-trust.json`, a map of `<mainRoot>\0<commandsHash>` → true.
 * `trust.ts` re-exports these; edit here, then run `node scripts/sync-vendored.mjs`.
 * See change: dashboard-grant-pipeline-trust (D5, D9).
 */
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

export function homeDir(): string {
  return process.env.HOME || process.env.USERPROFILE || os.homedir();
}

export function trustFilePath(home: string = homeDir()): string {
  return path.join(home, ".pi", "openspec-pipeline-trust.json");
}

export function trustKey(mainRoot: string, commandsHash: string): string {
  return `${path.resolve(mainRoot)}\u0000${commandsHash}`;
}

/** The trust map; a missing, empty, corrupt or unreadable file reads as empty. */
export function loadTrust(home?: string): Record<string, true> {
  try {
    const parsed: unknown = JSON.parse(fs.readFileSync(trustFilePath(home), "utf8"));
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) return parsed as Record<string, true>;
  } catch {
    /* missing / empty / corrupt / unreadable → untrusted */
  }
  return {};
}

export const sleepMs = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** Windows holds a file briefly while an indexer or antivirus scans it; `rename` then fails with one of these. */
const RENAME_RETRY_CODES = new Set(["EPERM", "EBUSY"]);
const RENAME_RETRIES = 3;
const RENAME_RETRY_DELAY_MS = 50;

/**
 * Add one grant, atomically (design D9): re-read the map, write a unique 0600 temp file next to the
 * target (`.<name>.<pid>.<rand>.tmp`), `rename` it over (3 × 50 ms retry on EPERM / EBUSY). A symlinked
 * trust file is written through its realpath, so the link survives. A failure leaves the previous file
 * untouched and removes the temp. Concurrent writers can still lose an update; a re-grant recovers.
 */
export async function recordTrust(mainRoot: string, commandsHash: string, home?: string): Promise<void> {
  const link = trustFilePath(home);
  fs.mkdirSync(path.dirname(link), { recursive: true });
  let file = link;
  try {
    file = fs.realpathSync(link);
  } catch {
    /* absent (or dangling): the write creates it at the link path */
  }
  const map = { ...loadTrust(home), [trustKey(mainRoot, commandsHash)]: true };
  const tmp = path.join(path.dirname(file), `.${path.basename(file)}.${process.pid}.${crypto.randomBytes(6).toString("hex")}.tmp`);
  try {
    fs.writeFileSync(tmp, `${JSON.stringify(map, null, 2)}\n`, { mode: 0o600, flag: "wx" });
    for (let attempt = 0; ; attempt++) {
      try {
        fs.renameSync(tmp, file);
        return;
      } catch (e) {
        const code = (e as NodeJS.ErrnoException).code;
        if (attempt >= RENAME_RETRIES || code === undefined || !RENAME_RETRY_CODES.has(code)) throw e;
        await sleepMs(RENAME_RETRY_DELAY_MS);
      }
    }
  } catch (e) {
    try {
      fs.unlinkSync(tmp);
    } catch {
      /* never written, or already gone */
    }
    throw e;
  }
}
