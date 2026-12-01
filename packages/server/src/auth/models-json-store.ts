/**
 * `<agentDir>/models.json` store: read and replace ONE `providers.<id>` block.
 *
 * Write = lock (`acquireLock`, 2 s `ELOCKED` retry) → read → whole-file refusals
 * (`unreadable`, `has_comments`, `legacy_shape`, `invalid_before`) → revision check →
 * `prepareBlock` (pre-pi refusals) → tmp file next to the real path → pi's two
 * layers on the result → revision/bytes re-check under the lock → rename (symlink and
 * mode kept, new file 0600). A failed write leaves `models.json` byte-identical and
 * no tmp file. Never logs values.
 *
 * See change: add-provider-advanced-settings (D3, tasks 2.1 / 2.3).
 */
import { createHash } from "node:crypto";
import { chmodSync, existsSync, mkdirSync, readFileSync, realpathSync, renameSync, statSync, unlinkSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { resolvePiAgentDir } from "@blackbelt-technology/pi-dashboard-shared/dashboard-paths.js";
import { parsePiJson, stripBom } from "@blackbelt-technology/pi-dashboard-shared/models-json-reader.js";
import type { ProviderBlock } from "@blackbelt-technology/pi-dashboard-shared/provider-overrides.js";
import { checkComposerRules, ValidatorMissingError, validateModelsJsonFile } from "../model-proxy/pi-models-validator.js";
import { acquireLock } from "./locked-json-file.js";
import { type BlockRefusal, prepareBlock } from "./provider-block-checks.js";

const PREFIX = "provider_overrides";
const LOCK_BUDGET_MS = 2_000;

const modelsJsonPath = (): string => join(resolvePiAgentDir(), "models.json");

const isRec = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

const refusal = (status: number, code: string, error: string): BlockRefusal => ({ status, code: `${PREFIX}.${code}`, error });

/** Whole-file refusal codes (409), also the GET `reason` for the first three. */
type FileRefusalCode = "unreadable" | "has_comments" | "legacy_shape" | "invalid_before";

function sortKeys(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(sortKeys);
  if (isRec(v)) return Object.fromEntries(Object.keys(v).sort().map((k) => [k, sortKeys(v[k])]));
  return v;
}

/** Hash of a stored block (key-order independent); absent block → hash of `null`. */
export function blockRevision(block: ProviderBlock | undefined): string {
  return createHash("sha256").update(JSON.stringify(sortKeys(block ?? null))).digest("hex").slice(0, 16);
}

/** True when a `//` comment token sits outside a string (pi's own tokenisation). */
function hasLineComments(text: string): boolean {
  for (const m of text.matchAll(/"(?:\\.|[^"\\])*"|\/\/[^\n]*/g)) if (m[0][0] !== '"') return true;
  return false;
}

interface FileState {
  /** Raw bytes read (null = file absent). */
  text: string | null;
  doc: Record<string, unknown>;
  /** Refusal that applies to the file as a whole (none = writable). */
  fileRefusal?: FileRefusalCode;
}

/** Parse the file as pi does and classify it. `{ unreadable }` when pi cannot parse it. */
function readState(real: string): { ok: true; state: FileState } | { ok: false; code: "unreadable" } {
  let text: string;
  try {
    text = readFileSync(real, "utf-8");
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return { ok: true, state: { text: null, doc: {} } };
    return { ok: false, code: "unreadable" };
  }
  let parsed: unknown;
  try {
    parsed = parsePiJson(text);
  } catch {
    return { ok: false, code: "unreadable" };
  }
  const state: FileState = { text, doc: {} };
  if (!isRec(parsed)) {
    state.fileRefusal = "legacy_shape"; // top-level array / scalar
    return { ok: true, state };
  }
  state.doc = parsed;
  if (hasLineComments(stripBom(text))) state.fileRefusal = "has_comments";
  else if (!isRec(parsed.providers) && ("models" in parsed || "providers" in parsed)) state.fileRefusal = "legacy_shape";
  return { ok: true, state };
}

const storedBlock = (doc: Record<string, unknown>, provider: string): ProviderBlock | undefined => {
  const providers = doc.providers;
  if (!isRec(providers) || !Object.hasOwn(providers, provider)) return undefined;
  const b = providers[provider];
  return isRec(b) ? (b as ProviderBlock) : undefined;
};

export interface StoreRead {
  /** Stored (unmasked) block; undefined when absent. */
  block: ProviderBlock | undefined;
  revision: string;
  /** Set when a write would be refused for the file as a whole. */
  fileRefusal?: FileRefusalCode;
}

/**
 * Read one provider's block, for GET. `invalid_before` needs pi's validator; a missing
 * validator is not reported here (the PUT fails closed with 503). Unreadable → refusal.
 */
export async function readModelsJsonBlock(provider: string): Promise<{ ok: true; read: StoreRead } | { ok: false; refusal: BlockRefusal }> {
  const real = resolveReal(modelsJsonPath());
  const r = readState(real);
  if (!r.ok) return { ok: false, refusal: refusal(409, "unreadable", "models.json cannot be parsed") };
  const { state } = r;
  let fileRefusal = state.fileRefusal;
  if (!fileRefusal && state.text !== null) {
    try {
      const v = await validateModelsJsonFile(real);
      if (!v.ok) fileRefusal = "invalid_before";
    } catch (err) {
      if (!(err instanceof ValidatorMissingError)) throw err;
    }
  }
  const block = storedBlock(state.doc, provider);
  return { ok: true, read: { block, revision: blockRevision(block), ...(fileRefusal ? { fileRefusal } : {}) } };
}

/** Existing models.json providers (ids), for the 404 rule; `[]` when absent/unreadable. */
export function listModelsJsonProviderIds(): string[] {
  const r = readState(resolveReal(modelsJsonPath()));
  if (!r.ok || !isRec(r.state.doc.providers)) return [];
  return Object.keys(r.state.doc.providers);
}

/** Stored block of one provider, sync and unlocked; undefined when the file is absent, unreadable or has no block. */
export function readStoredBlock(provider: string): ProviderBlock | undefined {
  const r = readState(resolveReal(modelsJsonPath()));
  return r.ok ? storedBlock(r.state.doc, provider) : undefined;
}

function resolveReal(p: string): string {
  try {
    return realpathSync(p);
  } catch {
    return p;
  }
}

export interface WriteOptions {
  provider: string;
  /** Block as sent (masked values allowed). */
  block: unknown;
  /** Revision the client read. */
  revision: string;
  /** True when pi itself ships the provider (its models supply a default `baseUrl`). */
  isBuiltIn: boolean;
  isSelfPointing: (url: string) => boolean;
}

export type WriteResult =
  | { ok: true; block: ProviderBlock; revision: string }
  | { ok: false; refusal: BlockRefusal };

/** Replace `providers.<provider>` in `models.json` under the lock. See the file header for the order of checks. */
export async function writeModelsJsonBlock(opts: WriteOptions): Promise<WriteResult> {
  const { provider } = opts;
  const target = modelsJsonPath();
  try {
    mkdirSync(dirname(target), { recursive: true });
  } catch {
    return fail(500, "write_failed", "Could not create the agent directory");
  }

  let compromised: Error | undefined;
  let release: () => Promise<void>;
  try {
    release = await acquireLock(target, LOCK_BUDGET_MS, (err) => {
      compromised ??= err;
      console.warn(`[models-json] lock compromised (${(err as { code?: string }).code ?? "unknown"})`);
    });
  } catch (err) {
    if ((err as { code?: string }).code === "ELOCKED") return fail(503, "locked", "models.json is locked by another writer");
    return fail(500, "write_failed", "Could not lock models.json");
  }

  let tmp: string | undefined;
  try {
    const real = resolveReal(target);
    const r = readState(real);
    if (!r.ok) return fail(409, "unreadable", "models.json cannot be parsed");
    const { state } = r;
    if (state.fileRefusal) return fail(409, state.fileRefusal, FILE_MESSAGES[state.fileRefusal]);

    if (state.text !== null) {
      const before = await validateModelsJsonFile(real);
      if (!before.ok) return fail(409, "invalid_before", `models.json already fails pi's check: ${before.message}`);
    }

    const stored = storedBlock(state.doc, provider);
    if (blockRevision(stored) !== opts.revision) return fail(409, "stale_revision", "The block changed since it was read");

    const prepared = prepareBlock({ incoming: opts.block, stored, prefix: PREFIX, isSelfPointing: opts.isSelfPointing });
    if (!prepared.ok) return { ok: false, refusal: prepared.refusal };
    const next = prepared.block;
    const removing = Object.keys(next).length === 0;
    // Nothing stored and nothing to store: no write (never create a file for `{}`).
    if (removing && stored === undefined) return { ok: true, block: next, revision: blockRevision(undefined) };

    const doc: Record<string, unknown> = { ...state.doc };
    const providers: Record<string, unknown> = isRec(doc.providers) ? { ...doc.providers } : {};
    if (removing) delete providers[provider];
    else providers[provider] = next;
    doc.providers = providers;

    // tmp beside the REAL path (a symlinked models.json is replaced at its target).
    tmp = `${real}.tmp-${process.pid}-${Date.now().toString(36)}`;
    const mode = existsSync(real) ? statSync(real).mode & 0o777 : 0o600;
    try {
      writeFileSync(tmp, `${JSON.stringify(doc, null, 2)}\n`, { mode });
      chmodSync(tmp, mode);
    } catch {
      return fail(500, "write_failed", "Could not write the temporary file");
    }

    const check = await validateModelsJsonFile(tmp);
    if (!check.ok) return fail(400, "rejected_by_pi", check.message);
    if (!removing) {
      const rule = checkComposerRules(provider, next, opts.isBuiltIn);
      if (rule) return fail(400, "rejected_by_pi", rule);
    }

    // Re-check under the lock: an unlocked hand edit made while pi's validator ran must win.
    const again = readState(real);
    if (!again.ok || again.state.text !== state.text) {
      return fail(409, "stale_revision", "models.json changed while the write was being checked");
    }
    if (compromised) return fail(500, "write_failed", "models.json lock was compromised");

    try {
      renameSync(tmp, real);
      tmp = undefined;
    } catch {
      return fail(500, "write_failed", "Could not replace models.json");
    }
    return { ok: true, block: next, revision: blockRevision(removing ? undefined : next) };
  } catch (err) {
    if (err instanceof ValidatorMissingError) return fail(503, "validator_missing", "pi's validator is unavailable");
    return fail(500, "write_failed", "Could not write models.json");
  } finally {
    if (tmp) {
      try {
        unlinkSync(tmp);
      } catch {
        /* already gone */
      }
    }
    try {
      await release();
    } catch {
      /* ignore cleanup errors */
    }
  }
}

const FILE_MESSAGES: Record<FileRefusalCode, string> = {
  unreadable: "models.json cannot be parsed",
  has_comments: "models.json holds // comments; a rewrite would drop them. Edit the file by hand.",
  legacy_shape: "models.json has no providers object",
  invalid_before: "models.json already fails pi's check",
};

function fail(status: number, code: string, error: string): { ok: false; refusal: BlockRefusal } {
  return { ok: false, refusal: refusal(status, code, error) };
}
