/**
 * Host-side `~/.pi/agent/providers.json` store: checked read (corrupt bytes are
 * quarantined, never rebuilt from `{}`), durable 0600 write (tmp open 0600 →
 * fsync → rename → fsync dir), and ONE in-process serialized write chain
 * shared by core provider CRUD (`server/src/routes/provider-routes.ts`) and the
 * plugin service `providersFile.update(ownedKeys, mutator)`.
 *
 * `update` is generic: the caller declares the top-level keys it owns; a
 * result that changes any other key is refused, and `providers` (credentials)
 * is never accepted. Parse errors are logged with path + reason only, never
 * file content. See change: extract-roles-from-core (design D6, task 2.7).
 */
import { createHash } from "node:crypto";
import {
  closeSync,
  existsSync,
  fchmodSync,
  fsyncSync,
  mkdirSync,
  openSync,
  readFileSync,
  renameSync,
  unlinkSync,
  writeFileSync,
  writeSync,
} from "node:fs";
import os from "node:os";
import { dirname, join } from "node:path";
import { isDeepStrictEqual } from "node:util";

/** `~/.pi/agent/providers.json`, resolved per call (tests move HOME). */
export function providersFilePath(): string {
  return join(os.homedir(), ".pi", "agent", "providers.json");
}

export interface CheckedProvidersRead {
  fileData: Record<string, unknown>;
  corrupt: boolean;
  quarantined: boolean;
}

/** Sha256 digests of corrupt-bytes backups made in THIS process (dedup). */
const quarantinedProviderBackups = new Set<string>();

/** `YYYYMMDDTHHMMSSsssZ` — sortable, millisecond precision, NTFS-safe (no `:`). */
function quarantineStamp(date = new Date()): string {
  return date.toISOString().replace(/[-:]/g, "").replace(".", "");
}

/**
 * Copy a corrupt providers.json's bytes to `providers.json.corrupt-<stamp>`
 * (exact bytes READ, `wx`, 0600, `-N` on EEXIST) so a refused write never
 * leaves the operator's configuration unrecoverable. Returns true on a dedup
 * hit too. Mirrors auth.json's quarantine (change: fix-corrupt-auth-json-500).
 */
function quarantineCorruptProvidersFile(path: string, bytes: Buffer): boolean {
  const digest = createHash("sha256").update(bytes).digest("hex");
  if (quarantinedProviderBackups.has(digest)) return true;
  const base = `${path}.corrupt-${quarantineStamp()}`;
  let target = base;
  for (let n = 1; ; n++) {
    try {
      writeFileSync(target, bytes, { flag: "wx", mode: 0o600 });
    } catch (err) {
      if ((err as NodeJS.ErrnoException)?.code === "EEXIST") {
        target = `${base}-${n}`;
        continue;
      }
      try {
        unlinkSync(target);
      } catch {
        /* best-effort cleanup */
      }
      console.warn(`[providers] could not quarantine corrupt providers.json: write ${target} failed:`, (err as Error)?.message ?? err);
      return false;
    }
    quarantinedProviderBackups.add(digest);
    console.warn(`[providers] providers.json is corrupt (unparseable content); quarantined a byte-exact copy to ${target}`);
    return true;
  }
}

/**
 * Checked read of the FULL providers.json. Content failures (truncated /
 * non-object / non-object `providers`) never throw: bytes are quarantined and
 * the caller gets `{}` + `corrupt: true`. Read failures other than ENOENT
 * throw. ENOENT → `{}`, not corrupt. GET paths tolerate `corrupt`; every WRITE
 * path refuses it.
 */
export function readProvidersFileChecked(path: string = providersFilePath()): CheckedProvidersRead {
  if (!existsSync(path)) return { fileData: {}, corrupt: false, quarantined: false };
  let bytes: Buffer;
  try {
    bytes = readFileSync(path);
  } catch (err) {
    if ((err as NodeJS.ErrnoException)?.code === "ENOENT") return { fileData: {}, corrupt: false, quarantined: false };
    throw err;
  }
  try {
    const text = bytes.toString("utf-8");
    const stripped = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
    const parsed: unknown = JSON.parse(stripped);
    if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) {
      throw new SyntaxError("providers.json content is not a JSON object");
    }
    // An array/string `providers` would silently drop or throw on a write
    // through it; `null`/absent means "no providers yet".
    const providers = (parsed as Record<string, unknown>).providers;
    if (providers !== undefined && providers !== null && (typeof providers !== "object" || Array.isArray(providers))) {
      throw new SyntaxError("providers.json `providers` is not a JSON object");
    }
    return { fileData: parsed as Record<string, unknown>, corrupt: false, quarantined: false };
  } catch (err) {
    if (!(err instanceof SyntaxError)) throw err;
    const quarantined = quarantineCorruptProvidersFile(path, bytes);
    return { fileData: {}, corrupt: true, quarantined };
  }
}

/** Best-effort fsync of a file or directory (directory fsync is not portable). */
function syncPath(path: string): void {
  let fd: number | undefined;
  try {
    fd = openSync(path, "r");
    fsyncSync(fd);
  } catch {
    /* durability is best-effort; never fail the write for it */
  } finally {
    if (fd !== undefined) {
      try {
        closeSync(fd);
      } catch {
        /* ignore */
      }
    }
  }
}

/**
 * Durable atomic write of the full file: open tmp `0600` (fchmod too — `mode`
 * applies only at creation) → write → fsync(tmp fd) → rename onto the file →
 * fsync(dir). The live file inherits the tmp inode's 0600 mode.
 */
export function writeProvidersFile(fileData: Record<string, unknown>, path: string = providersFilePath()): void {
  const dir = dirname(path);
  mkdirSync(dir, { recursive: true });
  const tmp = `${path}.tmp-${process.pid}-${Date.now()}`;
  const fd = openSync(tmp, "w", 0o600);
  try {
    try {
      fchmodSync(fd, 0o600);
    } catch {
      /* non-POSIX fs */
    }
    writeSync(fd, `${JSON.stringify(fileData, null, 2)}\n`, null, "utf-8");
    try {
      fsyncSync(fd);
    } catch {
      /* best-effort durability */
    }
  } finally {
    closeSync(fd);
  }
  renameSync(tmp, path);
  syncPath(dir);
}

// -- Serialized write chain ------------------------------------------------

let chain: Promise<unknown> = Promise.resolve();

/**
 * Run `fn` (a read-modify-write of providers.json) after every earlier queued
 * write settled. ONE chain per process, shared by provider CRUD and
 * `providersFile.update`, so an async mutator can never lose-update a
 * concurrent provider write (or vice versa).
 */
export function withProvidersFileWrite<T>(fn: () => T | Promise<T>): Promise<T> {
  const run = chain.then(fn, fn);
  chain = run.catch(() => undefined);
  return run;
}

// -- Plugin service ----------------------------------------------------------

export type ProvidersFileUpdateResult =
  | { ok: true; changed: boolean }
  | { ok: false; code: "forbidden-key" | "corrupt" | "outside-owned-keys" | "invalid"; error: string };

/** Mutator: receives a deep copy of the parsed file; returns the next document (or mutates + returns void). */
export type ProvidersFileMutator = (
  data: Record<string, unknown>,
) => Record<string, unknown> | undefined | Promise<Record<string, unknown> | undefined>;

/** Trusted-plugin seam over providers.json (D6). Absent for untrusted plugins. */
export interface PluginProvidersFile {
  update(ownedKeys: readonly string[], mutator: ProvidersFileMutator): Promise<ProvidersFileUpdateResult>;
}

/** First top-level key outside `owned` that was added, removed or changed between `before` and `next`. */
function firstChangedKeyOutside(
  before: Record<string, unknown>,
  next: Record<string, unknown>,
  owned: ReadonlySet<string>,
): string | undefined {
  for (const k of new Set([...Object.keys(before), ...Object.keys(next)])) {
    if (owned.has(k)) continue;
    const had = Object.hasOwn(before, k);
    if (had !== Object.hasOwn(next, k) || (had && !isDeepStrictEqual(before[k], next[k]))) return k;
  }
  return undefined;
}

/** Keys the host never hands to a plugin mutator's ownership. */
const FORBIDDEN_OWNED_KEYS = new Set(["providers"]);

/** One read-modify-write under the chain: checked read → mutator → owned-key check → durable write. */
async function applyUpdate(
  path: string,
  owned: ReadonlySet<string>,
  mutator: ProvidersFileMutator,
  warn: (m: string) => void,
): Promise<ProvidersFileUpdateResult> {
  const read = readProvidersFileChecked(path);
  if (read.corrupt) {
    warn(`[providers-file] refused update: ${path} is corrupt (quarantined: ${read.quarantined})`);
    const copy = read.quarantined ? " A byte-exact copy was quarantined beside it." : "";
    return { ok: false, code: "corrupt", error: `Refusing to write: ${path} is corrupt.${copy}` };
  }
  const before = read.fileData;
  const draft = structuredClone(before);
  const next = (await mutator(draft)) ?? draft;
  if (next === null || typeof next !== "object" || Array.isArray(next)) {
    return { ok: false, code: "invalid", error: "providersFile.update: mutator must return an object" };
  }
  const outside = firstChangedKeyOutside(before, next, owned);
  if (outside !== undefined) {
    warn(`[providers-file] refused update: key "${outside}" is outside the owned keys`);
    return { ok: false, code: "outside-owned-keys", error: `providersFile.update refuses a change to key "${outside}" (outside the owned keys)` };
  }
  if (isDeepStrictEqual(before, next)) return { ok: true, changed: false };
  writeProvidersFile(next, path);
  return { ok: true, changed: true };
}

export function createProvidersFileService(opts: { path?: () => string; warn?: (m: string) => void } = {}): PluginProvidersFile {
  const pathOf = opts.path ?? providersFilePath;
  const warn = opts.warn ?? ((m: string) => console.warn(m));
  return {
    async update(ownedKeys, mutator) {
      if (!Array.isArray(ownedKeys) || ownedKeys.length === 0 || ownedKeys.some((k) => typeof k !== "string" || k === "")) {
        return { ok: false, code: "invalid", error: "providersFile.update: ownedKeys must be a non-empty list of key names" };
      }
      const forbidden = ownedKeys.find((k) => FORBIDDEN_OWNED_KEYS.has(k) || k === "__proto__");
      if (forbidden) {
        warn(`[providers-file] refused update: key "${forbidden}" is never plugin-owned`);
        return { ok: false, code: "forbidden-key", error: `providersFile.update refuses key "${forbidden}"` };
      }
      const owned = new Set(ownedKeys);
      return withProvidersFileWrite(() => applyUpdate(pathOf(), owned, mutator, warn));
    },
  };
}
