/**
 * Agent credential guard: blocks pi tool calls that read, write or list the
 * dashboard credential files and pi's provider secrets, or that invoke the data key /
 * decrypt. Protected set: `plugin-credentials.json`, `vault.json`, the data-key file and
 * `PI_AGENT_SECRET_FILES` (`auth.json`, `mcp-auth.json`, `providers.json`,
 * `system-one/auth.json`) of `~/.pi/agent` and `PI_CODING_AGENT_DIR`. Always on,
 * no configuration, no switch (a switch is the first thing an injected prompt
 * would ask for). Best-effort protection against ACCIDENTAL disclosure, not a
 * sandbox: relative names from a nearby cwd, variable / string indirection,
 * encoded strings and scripts written to disk are NOT detected.
 *
 * Two rule families, decided before the interactive path gate prompts:
 *  - path rules (`read`/`edit`/`write`/`ls`/`find`/`grep`): the canonical target
 *    (shared `tool-path-resolve` resolver, both pi readings, follows symlinks) is a protected file
 *    or a sibling `<name>.*`; `grep` is also blocked on a directory that DIRECTLY
 *    contains a protected file (rg reads hidden files). A missing/empty `path` on
 *    `grep`/`find`/`ls` is the session cwd, as in pi.
 *  - text rules (EVERY tool, built-in / extension / MCP): string values under the
 *    command-bearing fields only (`SCANNED_FIELDS`), never the `write`/`edit`
 *    content fields; path-like protected references (no bare basenames), the data
 *    key service + a keychain verb, `security dump-keychain`, `credentials decrypt`.
 *
 * Fail closed: an internal error blocks only the call being evaluated. Log lines
 * name the tool and the rule id, never the command text or file content.
 * See change: encrypt-credentials-at-rest (D12); harden-agent-tool-guards (D1).
 */
import nodePath from "node:path";
import { PI_AGENT_SECRET_FILES } from "@blackbelt-technology/pi-dashboard-shared/agent-credential-files.js";
import {
  CREDENTIAL_FILE_BASENAMES,
  CREDENTIAL_KEYCHAIN_SERVICE,
  DATA_KEY_FILE_ENV,
} from "@blackbelt-technology/pi-dashboard-shared/credential-encryption.js";
import {
  canonicalizeTarget,
  defaultResolveEnv,
  type ResolveEnv,
  resolveToolPath,
  resolveToolTargets,
} from "./path-gate/resolve.js";

/** Rule ids carried by the `match=` token of the block log line. */
export type CredentialGuardRule = "path" | "grep-dir" | "text-path" | "text-keychain" | "text-dump" | "text-decrypt" | "depth";

export interface CredentialGuardDeps {
  env: NodeJS.ProcessEnv;
  homedir: string;
  /** One line per block / error. Never receives command text or file content. */
  log?: (line: string) => void;
  /** Resolver environment (tests). Default: the real host with `homeDir` = `homedir`. */
  resolveEnv?: ResolveEnv;
  /** Canonicaliser (tests inject a throwing one). Default: shared `canonicalizeTarget`. */
  canonicalize?: (absPath: string, env: ResolveEnv) => string;
}

export interface GuardEvent {
  toolName?: string;
  toolCallId?: string;
  input?: unknown;
}

export interface GuardCtx {
  cwd?: string;
  hasUI?: boolean;
}

export type GuardResult = { block: true; reason: string } | undefined;

/** Tools decided by the path rule (their `path` argument is a filesystem target). */
const PATH_TOOLS = ["read", "edit", "write", "ls", "find", "grep"] as const;
/** Tools whose missing/empty `path` means the session cwd (pi's behaviour). */
const CWD_DEFAULT_TOOLS = ["grep", "find", "ls"] as const;
/** String values are scanned only under these field names (any depth). */
const SCANNED_FIELDS: ReadonlySet<string> = new Set([
  "command", "script", "code", "args", "url", "path", "file", "filePath", "cwd", "pattern", "glob",
  // blender-wasm output/input targets (sculta_eval out[], sculta_export paths[], render input). See change: add-sculta-modelling.
  "out", "paths", "input",
]);
/** `write`/`edit` content fields: never scanned (their targets are covered by the path rule). */
const CONTENT_FIELDS: ReadonlySet<string> = new Set(["content", "newText", "oldText", "edits"]);
const CONTENT_TOOLS: ReadonlySet<string> = new Set(["write", "edit"]);
const MAX_DEPTH = 32;

const KEYCHAIN_VERBS = [
  "find-generic-password",
  "delete-generic-password",
  "secret-tool",
  "get-storedcredential",
  "credentialmanager",
  "cmdkey",
] as const;
const DUMP_RE = /security\s+dump-keychain/i;
const DECRYPT_RE = /credentials\s+decrypt/i;

/** Path-like reference form: lowercase, `\` → `/`. */
const norm = (s: string): string => s.replaceAll("\\", "/").toLowerCase();
/** Path comparison form: NFC + lowercase (never fail open on a case-folding volume). */
const fold = (s: string): string => s.normalize("NFC").toLowerCase();
/** Tool names reach the log: keep only a short, harmless token. */
const safeName = (s: unknown): string => String(s ?? "unknown").replace(/[^\w.:-]/g, "_").slice(0, 64);

/** Collect scanned strings: any depth, only under a scanned field name. False when nested too deep. */
function collectScanned(value: unknown, scanned: boolean, skipContent: boolean, depth: number, out: string[]): boolean {
  if (depth > MAX_DEPTH) return false;
  if (typeof value === "string") {
    if (scanned) out.push(value);
    return true;
  }
  if (Array.isArray(value)) return value.every((v) => collectScanned(v, scanned, skipContent, depth + 1, out));
  if (value && typeof value === "object") return collectFromObject(value as Record<string, unknown>, scanned, skipContent, depth, out);
  return true;
}

function collectFromObject(obj: Record<string, unknown>, scanned: boolean, skipContent: boolean, depth: number, out: string[]): boolean {
  for (const [k, v] of Object.entries(obj)) {
    if (skipContent && CONTENT_FIELDS.has(k)) continue;
    if (!collectScanned(v, scanned || SCANNED_FIELDS.has(k), skipContent, depth + 1, out)) return false;
  }
  return true;
}

/** The tool's path argument; a missing/empty `path` on grep/find/ls is the session cwd (pi's behaviour). */
function targetPathOf(tool: string, input: Record<string, unknown>, cwd: string): string | undefined {
  const raw = input.path;
  const missing = raw === undefined || raw === null || raw === "";
  const raw2 = missing && (CWD_DEFAULT_TOOLS as readonly string[]).includes(tool) ? cwd : raw;
  return typeof raw2 === "string" && raw2 !== "" ? raw2 : undefined; // else pi rejects it itself
}

export function createCredentialGuard(deps: CredentialGuardDeps) {
  const log = deps.log ?? (() => {});
  const canonicalize = deps.canonicalize ?? canonicalizeTarget;
  const resolveEnv = (): ResolveEnv => deps.resolveEnv ?? { ...defaultResolveEnv(), homeDir: deps.homedir };

  /** `PI_CODING_AGENT_DIR` as pi reads it: trimmed, a leading `~` expanded against the injected home. */
  const configuredAgentDir = (): string | undefined => {
    const raw = deps.env.PI_CODING_AGENT_DIR?.trim();
    if (!raw) return undefined;
    if (raw === "~") return deps.homedir;
    return raw.startsWith("~/") || raw.startsWith("~\\") ? nodePath.join(deps.homedir, raw.slice(2)) : raw;
  };

  /** The files protected under an agent dir: plugin credentials + the provider secrets. */
  const agentDirNames = (): string[] => [CREDENTIAL_FILE_BASENAMES["plugin-credentials"], ...PI_AGENT_SECRET_FILES];

  /** Protected files under `~/.pi/agent` and `~/.pi/dashboard` (home-relative, always on). */
  const homeProtected = (): string[] => [
    ...agentDirNames().map((n) => nodePath.join(deps.homedir, ".pi", "agent", ...n.split("/"))),
    nodePath.join(deps.homedir, ".pi", "dashboard", CREDENTIAL_FILE_BASENAMES.vault),
  ];

  /**
   * Protected files named by the environment: `PI_CODING_AGENT_DIR` copies and the data-key
   * file. Built from `deps.env` only, never from the path gate's `res.agentDir` (the guard
   * has no access to it).
   */
  const envProtected = (): string[] => {
    const out: string[] = [];
    const agentDir = configuredAgentDir();
    if (agentDir) for (const n of agentDirNames()) out.push(nodePath.resolve(agentDir, ...n.split("/")));
    const keyFile = deps.env[DATA_KEY_FILE_ENV];
    if (keyFile) out.push(nodePath.resolve(keyFile));
    return out;
  };

  /** Protected files, lexical (env read per call: cheap, and always current). */
  const protectedLexical = (): string[] => [...homeProtected(), ...envProtected()];

  /**
   * Canonical forms of the protected files. Each distinct directory is canonicalised once; a file
   * that is not itself a symlink is `canonical(dir)/<name>` (identical to canonicalising the file:
   * a missing or regular file adds nothing to its parent's real path), and a symlinked file takes the
   * full `canonicalize` (it follows the link). Keeps the per-call cost flat as the protected set grows.
   */
  const canonicalProtected = (env: ResolveEnv): string[] => {
    const dirs = new Map<string, string>();
    return protectedLexical().map((file) => {
      // `lexists` (non-throwing) first: most protected files do not exist, and a thrown ENOENT per file is the cost.
      const isLink = env.isSymlink ? (env.lexists ? env.lexists(file) && env.isSymlink(file) : env.isSymlink(file)) : true;
      if (isLink) return canonicalize(file, env);
      const dir = env.path.dirname(file);
      let real = dirs.get(dir);
      if (real === undefined) {
        real = canonicalize(dir, env);
        dirs.set(dir, real);
      }
      return env.path.join(real, env.path.basename(file));
    });
  };

  /**
   * The env-configured paths AS WRITTEN (not resolved). On win32 a POSIX-style value
   * (`/home/pi/.pi-key/data-key`) resolves to `D:\home\...`, which a command quoting
   * the configured string never contains; text rules match both forms.
   */
  const configuredLexical = (): string[] => {
    const out: string[] = [];
    // Both spellings: a text mention may carry the literal `~/…` form or the expanded one.
    for (const agentDir of new Set([deps.env.PI_CODING_AGENT_DIR?.trim(), configuredAgentDir()])) {
      if (agentDir) for (const n of agentDirNames()) out.push(`${agentDir.replace(/[\\/]+$/, "")}/${n}`);
    }
    const keyFile = deps.env[DATA_KEY_FILE_ENV];
    if (keyFile) out.push(keyFile);
    return out;
  };

  const block = (tool: string, rule: CredentialGuardRule): GuardResult => {
    log(`[credential-guard] blocked tool=${safeName(tool)} match=${rule}`);
    return { block: true, reason: `credential_guard: ${safeName(tool)} targets dashboard credential storage` };
  };

  /** Path rule on one canonical target; `isGrep` adds the directory rule. */
  function pathRule(canonical: string, protectedCanon: string[], isGrep: boolean): CredentialGuardRule | undefined {
    const t = fold(canonical);
    const dir = fold(nodePath.dirname(canonical));
    const base = fold(nodePath.basename(canonical));
    for (const p of protectedCanon) {
      const pf = fold(p);
      if (t === pf) return "path";
      // sibling `<name>.*` in the same directory (lock, temp, .corrupt-*, .undecryptable-*)
      if (dir === fold(nodePath.dirname(p)) && base.startsWith(`${fold(nodePath.basename(p))}.`)) return "path";
      if (isGrep && t === fold(nodePath.dirname(p))) return "grep-dir";
    }
    return undefined;
  }

  function decidePath(tool: string, input: Record<string, unknown>, ctx: GuardCtx): CredentialGuardRule | undefined {
    if (!(PATH_TOOLS as readonly string[]).includes(tool)) return undefined;
    const cwd = ctx.cwd || process.cwd();
    const raw = targetPathOf(tool, input, cwd);
    if (raw === undefined) return undefined;
    const env = resolveEnv();
    const protectedCanon = canonicalProtected(env);
    // Both pi readings of the path, plus the older one before `read`'s filename fallback.
    // See change: update-pi-core-1-11-adopt-apis (D8).
    const targets = new Set([...resolveToolTargets(raw, cwd, tool, env), resolveToolPath(raw, cwd, env)]);
    for (const t of targets) {
      const rule = pathRule(canonicalize(t, env), protectedCanon, tool === "grep");
      if (rule) return rule;
    }
    return undefined;
  }

  function textRule(s: string, needles: string[]): CredentialGuardRule | undefined {
    const n = norm(s);
    if (needles.some((needle) => n.includes(needle))) return "text-path";
    if (n.includes(CREDENTIAL_KEYCHAIN_SERVICE) && KEYCHAIN_VERBS.some((v) => n.includes(v))) return "text-keychain";
    if (DUMP_RE.test(s)) return "text-dump";
    if (DECRYPT_RE.test(s)) return "text-decrypt";
    return undefined;
  }

  function decideText(tool: string, input: unknown): CredentialGuardRule | undefined {
    const strings: string[] = [];
    if (!collectScanned(input, false, CONTENT_TOOLS.has(tool), 0, strings)) return "depth";
    if (strings.length === 0) return undefined;
    // Explicit list (no index coupling to `protectedLexical()`): the literal `.pi/agent/<name>`
    // and `.pi/dashboard/vault.json` references, the env-named paths, and the env paths as written.
    const needles = [
      ...agentDirNames().map((n) => `.pi/agent/${n}`),
      `.pi/dashboard/${CREDENTIAL_FILE_BASENAMES.vault}`,
      ...envProtected().map(norm),
      ...configuredLexical().map(norm),
    ];
    for (const s of strings) {
      const rule = textRule(s, needles);
      if (rule) return rule;
    }
    return undefined;
  }

  function handler(event: GuardEvent, ctx: GuardCtx): GuardResult {
    const tool = typeof event?.toolName === "string" ? event.toolName : "";
    try {
      const input = event?.input ?? {};
      const asRecord = (input && typeof input === "object" ? input : {}) as Record<string, unknown>;
      const rule = decidePath(tool, asRecord, ctx ?? {}) ?? decideText(tool, input);
      return rule ? block(tool, rule) : undefined;
    } catch {
      // Fail closed for THIS call only; never log the error text (it may carry a path).
      log(`[credential-guard] error tool=${safeName(tool)}`);
      return { block: true, reason: `credential_guard: ${safeName(tool)} could not be checked` };
    }
  }

  return { handler };
}

/**
 * The `tool_call` handler `bridge.ts` registers: a no-op for a stale bridge
 * instance (after /reload), otherwise the guard. Deliberately NOT wrapped in the
 * fail-open `safe()`: the guard itself maps an internal error to a block.
 */
export function createCredentialGuardToolCallHandler(
  guard: ReturnType<typeof createCredentialGuard>,
  isActive: () => boolean,
): (event: GuardEvent, ctx: GuardCtx) => GuardResult {
  return (event, ctx) => {
    if (!isActive()) return undefined;
    return guard.handler(event, ctx);
  };
}
