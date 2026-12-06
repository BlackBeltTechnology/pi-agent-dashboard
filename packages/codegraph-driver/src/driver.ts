/**
 * The CodeGraph driver: a thin, never-throwing adapter over the CLI.
 *
 * Maps 1:1 onto the CLI (`init`, `sync`, `index`, `status --json`, `explore`, `unlock`).
 * `explore` is plain text (the CLI has no `--json` for it — spike 6.1); only `status`
 * is parsed as JSON. Every write goes through ONE per-cwd queue, a stale writer lock is
 * recovered (never a live one), and every spawn carries the no-daemon / no-telemetry env.
 *
 * See change: add-codegraph-code-plane (tasks 2.1–2.11, design D3, D5).
 */
import { statSync } from "node:fs";
import path from "node:path";
import { type InstallOptions, type InstallResult, installViaNpm } from "./install.js";
import { inspectLock } from "./lock.js";
import { validateQuery } from "./query.js";
import { type ResolveOptions, resolveBinary, userInstallPrefix } from "./resolve-binary.js";
import {
  DEFAULT_INIT_IDLE_MS,
  DEFAULT_QUERY_TIMEOUT_MS,
  DEFAULT_SYNC_TIMEOUT_MS,
  type RawOutcome,
  run,
} from "./spawn.js";
import { parseStatus } from "./status.js";
import type { DriverError, DriverResult, IndexStatus, Presence, ResolvedBinary, ResolveOutcome } from "./types.js";
import { WriterQueue } from "./writer-queue.js";

export interface DriverOptions {
  resolve?: ResolveOptions;
  /** Bound for `status`/`explore` (default 10s). */
  queryTimeoutMs?: number;
  /** Bound for `sync` (default 120s). */
  syncTimeoutMs?: number;
  /** `init`/`index` are killed only after this long with no output and no index-file activity (default 3 min). */
  initIdleMs?: number;
  /** How long a resolved binary is trusted before the ladder is walked again (default 30s; failures are cached 5s). */
  resolveTtlMs?: number;
}

export interface Driver {
  resolve(): Promise<ResolveOutcome>;
  presence(cwd: string): Promise<Presence>;
  status(cwd: string): Promise<DriverResult<IndexStatus>>;
  explore(cwd: string, query: string): Promise<DriverResult<string>>;
  init(cwd: string): Promise<DriverResult<void>>;
  sync(cwd: string): Promise<DriverResult<void>>;
  index(cwd: string): Promise<DriverResult<void>>;
  unlock(cwd: string): Promise<DriverResult<void>>;
  install(options?: InstallOptions): Promise<InstallResult>;
  /** Forget the cached ladder result (after an install or an override change). */
  invalidate(): void;
  /** True while a writer (init/sync/index) is running or queued for `cwd`. */
  writerBusy(cwd: string): boolean;
}

const LOCK_RE = /locked by another process|database is locked/i;

function fromRaw(out: Exclude<RawOutcome, { kind: "done" }> | Extract<RawOutcome, { kind: "done" }>): DriverError | undefined {
  switch (out.kind) {
    case "spawn-error":
      return { kind: "error", code: "spawn-failed", reason: out.message };
    case "timeout":
      return { kind: "error", code: "timeout", reason: "codegraph timed out" };
    case "stalled":
      return { kind: "error", code: "stalled", reason: "codegraph made no progress and was stopped" };
    case "done": {
      if (out.exitCode === 0) return undefined;
      const text = `${out.stderr}\n${out.stdout}`;
      return {
        kind: "error",
        code: LOCK_RE.test(text) ? "lock-held" : "exit-nonzero",
        reason: text.trim().slice(-400) || `codegraph exited with code ${out.exitCode}`,
        exitCode: out.exitCode,
        stderr: out.stderr.slice(-400),
      };
    }
  }
}

/** Newest mtime among the index files — the `init` liveness signal. */
function indexActivity(cwd: string): () => number | undefined {
  const files = ["codegraph.db", "codegraph.db-wal", "codegraph.db-shm"].map((f) => path.join(cwd, ".codegraph", f));
  return () => {
    let newest: number | undefined;
    for (const f of files) {
      try {
        const m = statSync(f).mtimeMs;
        if (newest === undefined || m > newest) newest = m;
      } catch {
        /* absent */
      }
    }
    return newest;
  };
}

export function createDriver(options: DriverOptions = {}): Driver {
  const queryTimeoutMs = options.queryTimeoutMs ?? DEFAULT_QUERY_TIMEOUT_MS;
  const syncTimeoutMs = options.syncTimeoutMs ?? DEFAULT_SYNC_TIMEOUT_MS;
  const initIdleMs = options.initIdleMs ?? DEFAULT_INIT_IDLE_MS;
  const ttl = options.resolveTtlMs ?? 30_000;
  const queue = new WriterQueue();
  let cached: { at: number; outcome: ResolveOutcome } | undefined;

  const resolveOpts = (): ResolveOptions => ({
    ...options.resolve,
    extraPrefixes: [...(options.resolve?.extraPrefixes ?? []), userInstallPrefix()],
  });

  const resolve = async (): Promise<ResolveOutcome> => {
    const now = Date.now();
    if (cached && now - cached.at < (cached.outcome.kind === "ok" ? ttl : 5_000)) return cached.outcome;
    const outcome = await resolveBinary(resolveOpts());
    cached = { at: now, outcome };
    return outcome;
  };

  /** Resolve, run, and map every outcome into the three-way result. */
  const exec = async <T>(
    cwd: string,
    args: string[],
    runOpts: { timeoutMs?: number; idle?: { timeoutMs: number; activity?: () => number | undefined } },
    parse: (stdout: string) => DriverResult<T>,
  ): Promise<DriverResult<T>> => {
    const r = await resolve();
    if (r.kind !== "ok") return { kind: "unavailable", reason: r.reason, installHint: r.installHint };
    const out = await run(r.binary as ResolvedBinary, args, { cwd, ...runOpts });
    if (out.kind === "spawn-error") cached = undefined; // the binary vanished — re-walk the ladder next time
    const err = fromRaw(out);
    if (err) return err;
    return parse((out as Extract<RawOutcome, { kind: "done" }>).stdout);
  };

  const unlock = (cwd: string): Promise<DriverResult<void>> =>
    queue.run(cwd, "unlock", () => exec(cwd, ["unlock", cwd], { timeoutMs: queryTimeoutMs }, () => ({ kind: "ok", value: undefined })));

  /** A writer, with ONE stale-lock recovery attempt. A lock held by a live process is never cleared. */
  const writer = async (cwd: string, op: () => Promise<DriverResult<void>>): Promise<DriverResult<void>> => {
    const first = await op();
    if (first.kind !== "error" || first.code !== "lock-held") return first;
    const lock = inspectLock(cwd);
    if (lock.state === "live") return first;
    const cleared = await exec(cwd, ["unlock", cwd], { timeoutMs: queryTimeoutMs }, () => ({ kind: "ok", value: undefined }) as DriverResult<void>);
    if (cleared.kind !== "ok") return first;
    return op();
  };

  const ok = (): DriverResult<void> => ({ kind: "ok", value: undefined });

  const status = (cwd: string): Promise<DriverResult<IndexStatus>> =>
    exec(cwd, ["status", cwd, "--json"], { timeoutMs: queryTimeoutMs }, (stdout) => {
      const parsed = parseStatus(stdout);
      return parsed ? { kind: "ok", value: parsed } : { kind: "error", code: "malformed-output", reason: "codegraph status returned unparseable JSON" };
    });

  const idleFor = (cwd: string) => ({ timeoutMs: initIdleMs, activity: indexActivity(cwd) });

  return {
    resolve,
    status,
    async presence(cwd) {
      const r = await resolve();
      if (r.kind !== "ok") return { binaryResolved: false, indexed: false };
      const s = await status(cwd);
      return { binaryResolved: true, indexed: s.kind === "ok" && s.value.ready };
    },
    async explore(cwd, query) {
      const q = validateQuery(query);
      if (!q.ok) return { kind: "error", code: "invalid-query", reason: q.reason };
      // `--` ends option parsing so a query like `--help` is a query, not a flag.
      return exec(cwd, ["explore", "--path", cwd, "--", q.query], { timeoutMs: queryTimeoutMs }, (stdout) => ({ kind: "ok", value: stdout }));
    },
    init: (cwd) =>
      queue.run(cwd, "init", () =>
        writer(cwd, async () => {
          // An interrupted init leaves `.codegraph/` behind: re-running `init` would refuse
          // ("Already initialized"), so rebuild with `index` in that case.
          const s = await status(cwd);
          if (s.kind === "ok" && s.value.initialized) {
            return exec(cwd, ["index", cwd], { idle: idleFor(cwd) }, ok);
          }
          return exec(cwd, ["init", cwd, "--yes"], { idle: idleFor(cwd) }, ok);
        }),
      ),
    sync: (cwd) => queue.run(cwd, "sync", () => writer(cwd, () => exec(cwd, ["sync", cwd], { timeoutMs: syncTimeoutMs }, ok))),
    index: (cwd) => queue.run(cwd, "index", () => writer(cwd, () => exec(cwd, ["index", cwd], { idle: idleFor(cwd) }, ok))),
    unlock,
    async install(opts) {
      const res = await installViaNpm({ ...opts, env: opts?.env ?? options.resolve?.env });
      cached = undefined;
      return res;
    },
    invalidate() {
      cached = undefined;
    },
    writerBusy: (cwd) => queue.busy(cwd),
  };
}
