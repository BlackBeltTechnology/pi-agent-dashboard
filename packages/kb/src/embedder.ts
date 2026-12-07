// Embedder seam (change: add-omni-embedding-retrieval, design D3/D4/D5). The kb
// search/eval/embed layers obtain embeddings ONLY through `Embedder`, so tests
// substitute an in-memory fake and the real implementation (`HttpEmbedder`,
// below) talks to the local sidecar over loopback HTTP (plain `fetch`, no new dependency).
import { spawn as nodeSpawn } from "node:child_process"; // ban:child_process-ok (kb package is self-contained; spawns the omni-embed sidecar)
import { createHash } from "node:crypto";
import { closeSync, mkdirSync, openSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { basename, delimiter, dirname, join, resolve } from "node:path";

/** Item modalities the sidecar understands (`text` items carry `text`, files a `path`). */
export type EmbedModality = "image" | "pdf-page" | "audio" | "video";

/** Audio/video slice, seconds (sidecar contract: `0 <= start < end`). */
export interface EmbedWindow {
  start: number;
  end: number;
}

/** A file item. Wire shape of the sidecar: `window` (audio/video), `page` + `dpi` (pdf-page, top level),
 *  `fps` = video frame-sampling hint. See change: add-omni-embedding-retrieval (section 7). */
export type EmbedItem =
  | { text: string }
  | { path: string; modality: EmbedModality; window?: EmbedWindow; page?: number; dpi?: number; fps?: number };

export interface EmbedRequest {
  /** `query` for a search query, `document` for stored units. */
  kind: "query" | "document";
  instruction?: string;
  items: EmbedItem[];
}

export interface EmbedResult {
  model: string;
  dim: number;
  /** One L2-normalised vector per item, in input order. */
  vectors: Float32Array[];
}

export interface EmbedderHealth {
  ok: boolean;
  model: string;
  dim: number;
  device?: string;
  loaded: boolean;
  /** Per-modality validation verdicts (`text`, `image`, `audio`, …). */
  validated: Record<string, boolean>;
  configHash?: string;
}

export interface Embedder {
  /** Model id the vectors belong to (also the vector-plane key). */
  readonly model: string;
  embed(req: EmbedRequest, opts?: { signal?: AbortSignal }): Promise<EmbedResult>;
  health(opts?: { signal?: AbortSignal }): Promise<EmbedderHealth>;
  close?(): void | Promise<void>;
}

/** Why an embed call failed — `hybridSearch` maps this to its fallback reason. */
export type EmbedFailureKind = "unreachable" | "timeout" | "error" | "unvalidated";

export class EmbedderError extends Error {
  readonly kind: EmbedFailureKind;
  constructor(kind: EmbedFailureKind, message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = "EmbedderError";
    this.kind = kind;
  }
}

// ---------------------------------------------------------------------------
// HttpEmbedder — client of the local `pi-omni-embed serve` sidecar (design D3).
//
// One instance per STATE DIR: `sidecar.json` (0600) `{port, token, pid, model, configHash}` is
// written by the sidecar; `sidecar.lock` (created O_EXCL by the client that spawns) serialises
// spawn/restart between concurrent clients, with stale-PID reaping. A live instance is reused only
// when its `configHash` (model + allowlisted roots) equals ours, else THAT instance is restarted.
// The sidecar (packages/omni-embed `serve`) receives its configuration from the spawn: env
//   OMNI_EMBED_STATE_DIR, OMNI_EMBED_MODEL, OMNI_EMBED_ROOTS (allowlist, path-delimiter separated)
// and the argument `--idle-minutes <n>` appended to `omni.sidecarCommand`. It computes its own
// `configHash` (omni_embed.config.Config.config_hash); `sidecarConfigHash` below MUST stay the
// same algorithm (golden-vector test in sidecar-client.test.ts).
// ---------------------------------------------------------------------------

export interface SidecarInfo {
  port: number;
  token: string;
  pid: number;
  model: string;
  configHash: string;
}

/** `os.path.realpath` semantics: resolve symlinks as far as the path exists, keep the rest. */
function realpathLoose(p: string): string {
  try {
    return realpathSync.native(p);
  } catch {
    const parent = dirname(p);
    return parent === p ? p : join(realpathLoose(parent), basename(p));
  }
}

/** Default per-item caps of the sidecar (design D3); part of its config fingerprint. */
const SIDECAR_CAPS = { audioSeconds: 600, fileBytes: 1 << 30, textChars: 128_000, videoSeconds: 300 } as const;

/** Fingerprint of the effective sidecar configuration the client wants. Same algorithm as the
 *  sidecar's `Config.config_hash()`: first 16 hex of sha256 over the canonical JSON
 *  `{caps, model, roots}` (sorted keys, no spaces, roots real-pathed + sorted). */
export function sidecarConfigHash(model: string, allowlist: string[]): string {
  const roots = [...new Set(allowlist.map((r) => realpathLoose(resolve(r))))].sort();
  return createHash("sha256").update(JSON.stringify({ caps: SIDECAR_CAPS, model, roots })).digest("hex").slice(0, 16);
}

/** Default state dir of the user's instance (`OMNI_EMBED_STATE_DIR` overrides). */
export function omniStateDir(): string {
  return process.env.OMNI_EMBED_STATE_DIR || join(homedir(), ".pi", "omni-embed", "run");
}

export interface HttpEmbedderOpts {
  model: string;
  stateDir?: string;
  /** Absolute roots file items may live under (kb `omni.mediaRoots`, plus the repo root for eval). */
  allowlist?: string[];
  /** Command that starts the sidecar, split on whitespace (default `pi-omni-embed serve`). */
  sidecarCommand?: string;
  idleMinutes?: number;
  /** Extra environment for the spawned sidecar. */
  env?: Record<string, string>;
  /** How long `ensure()` waits for a spawned sidecar to publish its state file. */
  spawnTimeoutMs?: number;
  /** A lock older than this is reaped even when its pid looks alive. */
  lockStaleMs?: number;
  /** Test seam: replaces `child_process.spawn`. */
  spawnFn?: typeof nodeSpawn;
}

const pidAlive = (pid: number): boolean => {
  try {
    process.kill(pid, 0); // ban:process-kill-ok kb self-contained; signal 0 = liveness probe
    return true;
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === "EPERM";
  }
};
const sleep = (ms: number, signal?: AbortSignal): Promise<void> =>
  new Promise((res, rej) => {
    if (signal?.aborted) return rej(new EmbedderError("timeout", "aborted"));
    const t = setTimeout(res, ms);
    signal?.addEventListener("abort", () => { clearTimeout(t); rej(new EmbedderError("timeout", "aborted")); }, { once: true });
  });
const errText = async (r: Response): Promise<string> => {
  const raw = (await r.text().catch(() => "")).trim();
  try {
    const j = JSON.parse(raw) as { error?: unknown; detail?: unknown; message?: unknown };
    return String(j.error ?? j.detail ?? j.message ?? raw);
  } catch {
    return raw;
  }
};

export class HttpEmbedder implements Embedder {
  readonly model: string;
  readonly configHash: string;
  private readonly stateDir: string;
  private readonly allowlist: string[];
  private readonly command: string[];
  private readonly idleMinutes: number;
  private readonly extraEnv: Record<string, string>;
  private readonly spawnTimeoutMs: number;
  private readonly lockStaleMs: number;
  private readonly spawnFn: typeof nodeSpawn;

  constructor(opts: HttpEmbedderOpts) {
    this.model = opts.model;
    this.stateDir = opts.stateDir ?? omniStateDir();
    this.allowlist = [...new Set((opts.allowlist ?? []).map((r) => resolve(r)))].sort();
    this.command = (opts.sidecarCommand ?? "pi-omni-embed serve").trim().split(/\s+/);
    this.idleMinutes = opts.idleMinutes ?? 15;
    this.extraEnv = opts.env ?? {};
    this.spawnTimeoutMs = opts.spawnTimeoutMs ?? 30_000;
    this.lockStaleMs = opts.lockStaleMs ?? 60_000;
    this.spawnFn = opts.spawnFn ?? nodeSpawn;
    this.configHash = sidecarConfigHash(this.model, this.allowlist);
  }

  private get statePath() { return join(this.stateDir, "sidecar.json"); }
  private get lockPath() { return join(this.stateDir, "sidecar.lock"); }

  private readState(): SidecarInfo | null {
    try {
      const j = JSON.parse(readFileSync(this.statePath, "utf8")) as Partial<SidecarInfo>;
      if (typeof j.port === "number" && typeof j.token === "string" && typeof j.pid === "number") return { model: "", configHash: "", ...j } as SidecarInfo;
    } catch { /* absent or half-written: treated as no instance */ }
    return null;
  }
  private readLockPid(): number | null {
    try {
      const n = Number(readFileSync(this.lockPath, "utf8").trim());
      return Number.isInteger(n) && n > 0 ? n : null;
    } catch {
      return null;
    }
  }
  /** Take `sidecar.lock` (O_EXCL). A lock whose pid is dead, or that outlived `lockStaleMs`, is reaped. */
  private tryLock(): boolean {
    mkdirSync(this.stateDir, { recursive: true });
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const fd = openSync(this.lockPath, "wx", 0o600);
        writeFileSync(fd, String(process.pid));
        closeSync(fd);
        return true;
      } catch (e) {
        if ((e as NodeJS.ErrnoException).code !== "EEXIST") throw e;
        const pid = this.readLockPid();
        let age = 0;
        try { age = Date.now() - statSync(this.lockPath).mtimeMs; } catch { continue; } // vanished: retry
        if ((pid !== null && pidAlive(pid) && age < this.lockStaleMs)) return false;
        if (pid === null && age < 1000) return false; // creator has not written its pid yet
        rmSync(this.lockPath, { force: true }); // stale: dead holder, or over-age
      }
    }
    return false;
  }
  private unlock(): void {
    rmSync(this.lockPath, { force: true });
  }

  /** Stop a live instance (SIGTERM, then SIGKILL) and drop its state file. */
  private async stop(info: SidecarInfo): Promise<void> {
    try { process.kill(info.pid, "SIGTERM"); /* ban:process-kill-ok kb self-contained sidecar stop */ } catch { /* already gone */ }
    for (let i = 0; i < 150 && pidAlive(info.pid); i++) await sleep(20);
    if (pidAlive(info.pid)) try { process.kill(info.pid, "SIGKILL"); /* ban:process-kill-ok kb self-contained sidecar stop */ } catch { /* raced */ }
    for (let i = 0; i < 100 && pidAlive(info.pid); i++) await sleep(20);
    if (this.readState()?.pid === info.pid) rmSync(this.statePath, { force: true });
  }

  /** Start the sidecar and wait for it to publish a state file with the child's pid. The lock is
   *  re-pointed at the child, so a client that gives up (query timeout) leaves a lock that stays
   *  valid exactly as long as the child is still starting. */
  private async spawnAndWait(signal?: AbortSignal): Promise<SidecarInfo> {
    const [cmd, ...cmdArgs] = this.command;
    const args = [...cmdArgs, "--idle-minutes", String(this.idleMinutes)];
    const child = this.spawnFn(cmd, args, {
      detached: true,
      stdio: "ignore",
      env: {
        ...process.env,
        ...this.extraEnv,
        OMNI_EMBED_STATE_DIR: this.stateDir,
        OMNI_EMBED_MODEL: this.model,
        OMNI_EMBED_ROOTS: this.allowlist.join(delimiter),
      },
    });
    let failure: string | null = null;
    child.on("error", (e) => { failure = `cannot start \`${this.command.join(" ")}\`: ${(e as Error).message} — run \`pi-omni-embed doctor\``; });
    child.on("exit", (code, sig) => { failure ??= `sidecar exited before it was ready (${sig ?? `code ${code}`})`; });
    child.unref();
    if (child.pid) writeFileSync(this.lockPath, String(child.pid));
    const deadline = Date.now() + this.spawnTimeoutMs;
    for (;;) {
      const st = this.readState();
      if (st && child.pid && st.pid === child.pid) return st;
      if (failure) throw new EmbedderError("unreachable", failure);
      if (Date.now() > deadline) {
        try { if (child.pid) process.kill(child.pid, "SIGKILL"); /* ban:process-kill-ok kb self-contained sidecar stop */ } catch { /* gone */ }
        throw new EmbedderError("unreachable", `sidecar did not publish ${this.statePath} within ${this.spawnTimeoutMs} ms`);
      }
      await sleep(20, signal); // abort: the child keeps starting; the lock follows it
    }
  }

  /** Make sure a healthy instance with our configHash runs, spawning or restarting as needed. */
  async ensure(opts: { signal?: AbortSignal } = {}): Promise<SidecarInfo> {
    const deadline = Date.now() + this.spawnTimeoutMs + 5_000;
    for (;;) {
      if (opts.signal?.aborted) throw new EmbedderError("timeout", "aborted");
      const st = this.readState();
      if (st && pidAlive(st.pid) && st.configHash === this.configHash) {
        if (this.readLockPid() === st.pid) this.unlock(); // the instance we waited for is up
        return st;
      }
      if (this.tryLock()) {
        let handedOver = false;
        try {
          const cur = this.readState();
          if (cur && pidAlive(cur.pid)) {
            if (cur.configHash === this.configHash) return cur; // another client finished first
            await this.stop(cur); // restart THAT instance: its config no longer matches ours
          } else if (cur) rmSync(this.statePath, { force: true }); // dead pid: stale state
          const started = await this.spawnAndWait(opts.signal);
          handedOver = true;
          return started;
        } catch (e) {
          // An abort leaves the child starting under its lock; a real failure frees the lock.
          if (!(e instanceof EmbedderError && e.kind === "timeout")) this.unlock();
          throw e;
        } finally {
          if (handedOver) this.unlock();
        }
      }
      if (Date.now() > deadline) throw new EmbedderError("unreachable", `timed out waiting for another client to start the sidecar (${this.lockPath})`);
      await sleep(25, opts.signal);
    }
  }

  private async call(path: string, init: { method: string; body?: string }, signal?: AbortSignal): Promise<Response> {
    for (let attempt = 0; ; attempt++) {
      const info = await this.ensure({ signal });
      try {
        const res = await fetch(`http://127.0.0.1:${info.port}${path}`, {
          method: init.method,
          body: init.body,
          headers: { authorization: `Bearer ${info.token}`, ...(init.body ? { "content-type": "application/json" } : {}) },
          signal,
        });
        if (res.status === 401 && attempt === 0) continue; // state file was replaced under us: re-read it
        return res;
      } catch (e) {
        if (signal?.aborted || (e as Error).name === "AbortError") throw new EmbedderError("timeout", "embedding request aborted", { cause: e });
        // Connection refused: the instance exited since we read its state (idle shutdown). Re-ensure once.
        if (attempt === 0) { if (this.readState()?.pid === info.pid && !pidAlive(info.pid)) rmSync(this.statePath, { force: true }); continue; }
        throw new EmbedderError("unreachable", `embedding service unreachable at 127.0.0.1:${info.port}: ${(e as Error).message}`, { cause: e });
      }
    }
  }

  async embed(req: EmbedRequest, opts: { signal?: AbortSignal } = {}): Promise<EmbedResult> {
    const res = await this.call("/embed", { method: "POST", body: JSON.stringify(req) }, opts.signal);
    if (!res.ok) {
      const msg = await errText(res);
      throw new EmbedderError(res.status === 400 && /validat/i.test(msg) ? "unvalidated" : "error", `embedding service answered ${res.status}: ${msg}`);
    }
    let body: { model: string; dim: number; vectors: number[][] };
    try {
      body = (await res.json()) as typeof body;
    } catch (e) {
      throw new EmbedderError("error", `embedding service sent an unreadable body: ${(e as Error).message}`, { cause: e });
    }
    if (!Array.isArray(body.vectors) || body.vectors.length !== req.items.length) throw new EmbedderError("error", `embedding service returned ${body.vectors?.length ?? 0} vectors for ${req.items.length} items`);
    return { model: body.model, dim: body.dim, vectors: body.vectors.map((v) => Float32Array.from(v)) };
  }

  async health(opts: { signal?: AbortSignal } = {}): Promise<EmbedderHealth> {
    const res = await this.call("/health", { method: "GET" }, opts.signal);
    if (!res.ok) throw new EmbedderError("error", `embedding service health answered ${res.status}`);
    return (await res.json()) as EmbedderHealth;
  }

  close(): void {
    // The instance is shared per state dir and shuts itself down after `idleMinutes`; nothing to release.
  }
}

/** `HttpEmbedder` for a resolved kb config: `omni.model`, `omni.mediaRoots` as the allowlist
 *  (relative entries resolve against the config's cwd, `~/` against HOME), `omni.sidecarCommand`. */
/** `omni.mediaRoots` as absolute paths (relative entries resolve against `cwd`, `~/` against HOME). */
export function mediaRootsFromConfig(cfg: { cwd?: string; omni: { mediaRoots: string[] } }): string[] {
  const cwd = cfg.cwd ?? process.cwd();
  return cfg.omni.mediaRoots.map((r) => (r.startsWith("~/") ? join(homedir(), r.slice(2)) : resolve(cwd, r)));
}

export function embedderFromConfig(
  cfg: { cwd?: string; omni: { model: string; mediaRoots: string[]; sidecarCommand: string; idleMinutes: number } },
  over: Partial<HttpEmbedderOpts> = {},
): HttpEmbedder {
  return new HttpEmbedder({ model: cfg.omni.model, allowlist: mediaRootsFromConfig(cfg), sidecarCommand: cfg.omni.sidecarCommand, idleMinutes: cfg.omni.idleMinutes, ...over });
}
