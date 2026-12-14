/**
 * Pipeline-trust registry (change: dashboard-grant-pipeline-trust, design D2/D3/D5/D6; tasks 2.2, 2.4).
 *
 * Transport-free. One pending request = one `projectRoot` + `commandsHash` of an untrusted
 * openspec-pipeline config, built ONLY from what the server reads from disk with the pipeline's own
 * trust core (no requester-supplied text ever enters a request, a payload or a log line). `approve`
 * is the only place trust is written, and only after the D3 order: pending → ladder → not
 * native-only → exact phrase → re-admit + re-resolve (hash unchanged) → `recordTrust`. Every
 * collaborator is injected (trust core, ladder readers, re-admission, Electron / boot-parent probes,
 * clock via `Date.now`, log sink) so the class is unit-testable under fake timers. Memory-only.
 *
 * Public API (callers = `routes/pipeline-trust-routes.ts`, the browser gateway, the native routes):
 *   - `create(input)` → `{ok:true, created, request} | {ok:false, code, lines?, requestId?, retryAfterMs?}`.
 *     `input = {origin: "http"|"ws", canonCwd, suppliedHash?, trustFile?}`. The CALLER admits `cwd`
 *     (`admitRouteCwd`) and passes the admission's `canonCwd`; an HTTP create must also pass
 *     `trustFile` (missing ⇒ `other_trust_file`, fail closed). Same `projectRoot`+hash → the pending
 *     id (`created: false`); a new hash for the same `projectRoot` supersedes the older request.
 *   - `get(id)` → `PipelineTrustView | undefined` (pending, or terminal for 10 min; the HTTP poll
 *     route answers `{state}` from it). `pendingSnapshot()` → `PipelineTrustRequestPayload[]`, oldest
 *     first (connect snapshot / dialog reconcile; `nativeOnly` is live).
 *   - `approve(id, phrase, via)` async → `{ok:true, request} | {ok:false, code}`. The CALLER first
 *     requires a live capability on an operate-tier socket (`holdsLiveCapability`), else
 *     `recordDroppedResponse()` and drop. `deny(id, via)` sync, same result shape.
 *   - `nativeOnly()` — server launched by Electron (`PI_DASHBOARD_ELECTRON_INSTANCE`) AND its boot
 *     parent is alive. `nativePending()` → `{id, projectRoot, mainRoot, commandsHash, lines,
 *     createdAt, expiresAt}[]` (every pending request, regardless of `nativeOnly`);
 *     `markNativeResult(id, "trusted"|"denied")` — `trusted` only when `isTrusted` already holds
 *     (else `not_trusted`, request stays pending); `denied` only ends the request. Neither writes trust.
 *   - `status(canonCwd)` → `{ok:true, hasConfig, valid, trusted, projectRoot, mainRoot} | {ok:false,
 *     code:"git_unavailable"}` (D7; resolves + checks the store, creates nothing).
 *   - `onChange(listener)` → unsubscribe. Events: `{type:"created", request}` and
 *     `{type:"state", id, state, request}` (terminal only) — the gateway broadcasts
 *     `pipeline_trust_request` / `pipeline_trust_state` from them.
 *   - `checkEligibility(origin)` → `PipelineTrustCode | null`; `recordDroppedResponse()`; `stats()`;
 *     `dispose()` clears the observer timer.
 *
 * Codes are `PipelineTrustCode` (shared browser-protocol). The observer (D6) is one unref'd 2 s
 * interval that runs only while a request is pending: it expires stale requests and moves a pending
 * request to `approved` once its hash is trusted by any path. The first terminal transition wins.
 */
import { randomUUID } from "node:crypto";
import * as fs from "node:fs";
import path from "node:path";
import * as trustCore from "@blackbelt-technology/pi-dashboard-openspec-pipeline/trust-core.js";
import type {
  PipelineTrustCode,
  PipelineTrustRequestPayload,
  PipelineTrustState,
  PipelineTrustTerminalState,
} from "@blackbelt-technology/pi-dashboard-shared/browser-protocol.js";
import { computeBootParentAlive } from "../lifecycle/boot-parent-liveness.js";
import type { HostGateMode } from "./prompt-channel.js";

// ── constants (design D2) ────────────────────────────────────────────────────

export const PIPELINE_TRUST_TTL_MS = 10 * 60_000;
/** How long a terminal request stays readable (`GET /requests/:id`). */
export const PIPELINE_TRUST_ENDED_KEEP_MS = 10 * 60_000;
export const PIPELINE_TRUST_HTTP_SLOTS = 2;
export const PIPELINE_TRUST_HUMAN_SLOTS = 2;
export const PIPELINE_TRUST_RATE_MAX = 3;
export const PIPELINE_TRUST_RATE_WINDOW_MS = 10 * 60_000;
export const PIPELINE_TRUST_OBSERVE_MS = 2_000;

// ── types ────────────────────────────────────────────────────────────────────

/** `http` = a create from `POST /api/pipeline-trust/requests` (agents / the CLI); `ws` = a human "Review & trust" open. */
export type PipelineTrustOrigin = "http" | "ws";
/** How an answer arrived (log field). Only the WebSocket settles; the native routes use `markNativeResult`. */
export type PipelineTrustVia = "ws";

/** The slice of the pipeline trust core the registry uses (method syntax: bivariant, so the real core fits). */
export interface PipelineTrustCore {
  /** Bounded resolve (config in `cwd` or its enclosing git checkout root); throws `ConfigError`. */
  resolveConfigIn(cwd: string): Pick<trustCore.Resolved, "projectRoot" | "commandsHash">;
  describeTrusted(resolved: Pick<trustCore.Resolved, "projectRoot" | "commandsHash">): string[];
  /** Async, 5 s, fail closed: rejects `GitUnavailableError` (`code === "git_unavailable"`). */
  findMainRootAsync(cwd: string): Promise<string>;
  isTrusted(mainRoot: string, commandsHash: string): boolean;
  recordTrust(mainRoot: string, commandsHash: string): Promise<void>;
  trustFilePath(): string;
}

export interface PipelineTrustDeps {
  /** Eligibility readers, evaluated live at create AND approve. */
  ladder: {
    killSwitch(): boolean;
    promptEnabled(): boolean;
    hostGateMode(): HostGateMode;
    /** Live capability-holding operate-tier sockets. */
    operatorCount(): number;
  };
  /**
   * Re-admit a stored `projectRoot` (`admitRouteCwd` + `admissionAllows`, token released) before a
   * settle. `false` — or a throw — refuses `cwd_not_admitted`.
   */
  readmit(projectRoot: string): Promise<boolean>;
  /** Default: the pipeline package's own trust core (`trust-core.js`). */
  core?: PipelineTrustCore;
  /** Default `fs.realpathSync` (trust-file compare). */
  realpath?(p: string): string;
  /** Default: `PI_DASHBOARD_ELECTRON_INSTANCE` is set. */
  electronInstance?(): boolean;
  /** Default: `computeBootParentAlive()`. */
  bootParentAlive?(): boolean;
  /** `[pipeline-trust]` log sink (default `console.log`). */
  log?(line: string): void;
  newId?(): string;
  /** Observer period (default 2 s). */
  observeMs?: number;
}

export interface PipelineTrustCreateInput {
  origin: PipelineTrustOrigin;
  /** The admission's canonical cwd (the caller ran `admitRouteCwd`). */
  canonCwd: string;
  /** HTTP only: the hash the caller computed; a different server hash is `hash_mismatch`. */
  suppliedHash?: string;
  /** HTTP: the caller's trust-file path (required); WS opens carry none. */
  trustFile?: string;
}

/** What a stored request looks like to callers: the shared payload + lifecycle. All server-derived. */
export interface PipelineTrustView extends PipelineTrustRequestPayload {
  state: PipelineTrustState;
  origin: PipelineTrustOrigin;
  /** Set once terminal. */
  endedAt?: number;
}

export interface PipelineTrustRefusal {
  ok: false;
  code: PipelineTrustCode;
  /** `config_invalid`: the resolver's lines. */
  lines?: string[];
  /** `rate_limited`: ms until a create may succeed. */
  retryAfterMs?: number;
}

export type PipelineTrustCreateResult = { ok: true; created: boolean; request: PipelineTrustView } | PipelineTrustRefusal;
export type PipelineTrustSettleResult = { ok: true; request: PipelineTrustView } | PipelineTrustRefusal;

export type PipelineTrustChange =
  | { type: "created"; request: PipelineTrustView }
  | { type: "state"; id: string; state: PipelineTrustTerminalState; request: PipelineTrustView };

export interface PipelineTrustNativeRequest {
  id: string;
  projectRoot: string;
  mainRoot: string;
  commandsHash: string;
  lines: string[];
  createdAt: number;
  expiresAt: number;
}

export type PipelineTrustStatus =
  | { ok: true; hasConfig: boolean; valid: boolean; trusted: boolean; projectRoot: string | null; mainRoot: string | null }
  | { ok: false; code: "git_unavailable" };

export interface PipelineTrustStats {
  pending: number;
  created: number;
  approved: number;
  denied: number;
  expired: number;
  superseded: number;
  refused: number;
  droppedResponses: number;
}

// ── helpers ──────────────────────────────────────────────────────────────────

/** The phrase an operator types to approve (matches the terminal): `trust <first 8 hex of the hash>`. */
export function pipelineTrustPhrase(commandsHash: string): string {
  return `trust ${commandsHash.slice(0, 8)}`;
}

const keyOf = (projectRoot: string, commandsHash: string): string => `${projectRoot}\u0000${commandsHash}`;

/** `realpath` that tolerates a missing tail: resolve the nearest existing ancestor, re-append the rest. */
function realpathLoose(p: string, realpath: (p: string) => string): string {
  try {
    return realpath(p);
  } catch {
    const parent = path.dirname(p);
    if (parent === p) return p;
    return path.join(realpathLoose(parent, realpath), path.basename(p));
  }
}

interface Stored {
  id: string;
  state: PipelineTrustState;
  origin: PipelineTrustOrigin;
  projectRoot: string;
  mainRoot: string;
  commandsHash: string;
  lines: string[];
  createdAt: number;
  expiresAt: number;
  endedAt?: number;
  /** An approve is between its first await and its terminal transition (blocks a concurrent write). */
  settling: boolean;
}

type Derived =
  | { ok: true; projectRoot: string; mainRoot: string; commandsHash: string; lines: string[] }
  | PipelineTrustRefusal;

// ── registry ─────────────────────────────────────────────────────────────────

export class PipelineTrustRegistry {
  private readonly core: PipelineTrustCore;
  private readonly realpath: (p: string) => string;
  private readonly pending = new Map<string, Stored>();
  private readonly ended = new Map<string, Stored>();
  private readonly keys = new Map<string, string>();
  private readonly httpCreations = new Map<string, number[]>();
  private readonly listeners = new Set<(e: PipelineTrustChange) => void>();
  private timer: ReturnType<typeof setInterval> | undefined;
  private readonly counters = { created: 0, approved: 0, denied: 0, expired: 0, superseded: 0, refused: 0, droppedResponses: 0 };

  private readonly deps: PipelineTrustDeps;

  constructor(deps: PipelineTrustDeps) {
    this.deps = deps;
    this.core = deps.core ?? trustCore;
    this.realpath = deps.realpath ?? ((p) => fs.realpathSync(p));
  }

  // ── reads ──────────────────────────────────────────────────────────────────

  get(id: string): PipelineTrustView | undefined {
    this.sweep();
    const r = this.pending.get(id) ?? this.ended.get(id);
    return r ? this.view(r) : undefined;
  }

  /** Pending requests, oldest first, as the payload the dialog renders (`nativeOnly` live). */
  pendingSnapshot(): PipelineTrustRequestPayload[] {
    this.sweep();
    return [...this.pending.values()].map((r) => this.payload(r));
  }

  stats(): PipelineTrustStats {
    this.sweep();
    return { pending: this.pending.size, ...this.counters };
  }

  recordDroppedResponse(): void {
    this.counters.droppedResponses += 1;
    this.log("[pipeline-trust] response-dropped reason=no-capability");
  }

  /** Server launched by Electron AND that app (its boot parent) is alive: only the native path approves (D5). */
  nativeOnly(): boolean {
    const electron = this.deps.electronInstance ?? (() => Boolean(process.env.PI_DASHBOARD_ELECTRON_INSTANCE));
    const alive = this.deps.bootParentAlive ?? computeBootParentAlive;
    return electron() && alive();
  }

  onChange(listener: (e: PipelineTrustChange) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  dispose(): void {
    this.stopTimer();
    this.listeners.clear();
  }

  // ── ladder (design D2) ─────────────────────────────────────────────────────

  /** First failing rung, or `null`. The prompting toggle applies to the HTTP origin only. */
  checkEligibility(origin: PipelineTrustOrigin): PipelineTrustCode | null {
    const l = this.deps.ladder;
    if (l.killSwitch()) return "disabled";
    if (origin === "http" && !l.promptEnabled()) return "prompting_disabled";
    if (l.hostGateMode() === "report") return "report_mode";
    if (l.operatorCount() === 0 && !this.nativeOnly()) return "no_operator";
    return null;
  }

  // ── create ─────────────────────────────────────────────────────────────────

  async create(input: PipelineTrustCreateInput): Promise<PipelineTrustCreateResult> {
    this.sweep();
    const refuse = (f: PipelineTrustRefusal): PipelineTrustRefusal => {
      this.counters.refused += 1;
      this.log(`[pipeline-trust] refused id=- project=${JSON.stringify(input.canonCwd)} origin=${input.origin} reason=${f.code}`);
      return f;
    };

    const derived = await this.preflight(input);
    if (!derived.ok) return refuse(derived);

    // The awaits above let another create or the clock move: sweep again before keying and bounds.
    this.sweep();
    const existingId = this.keys.get(keyOf(derived.projectRoot, derived.commandsHash));
    const existing = existingId ? this.pending.get(existingId) : undefined;
    if (existing) return { ok: true, created: false, request: this.view(existing) };

    const now = Date.now();
    const older = [...this.pending.values()].find((r) => r.projectRoot === derived.projectRoot);
    const bound = this.checkBounds(input.origin, derived.projectRoot, older, now);
    if (bound) return refuse(bound);

    const request: Stored = {
      id: (this.deps.newId ?? randomUUID)(),
      state: "pending",
      origin: input.origin,
      projectRoot: derived.projectRoot,
      mainRoot: derived.mainRoot,
      commandsHash: derived.commandsHash,
      lines: derived.lines,
      createdAt: now,
      expiresAt: now + PIPELINE_TRUST_TTL_MS,
      settling: false,
    };
    if (older) this.finish(older, "superseded", "superseded");
    this.pending.set(request.id, request);
    this.keys.set(keyOf(request.projectRoot, request.commandsHash), request.id);
    if (input.origin === "http") this.httpCreations.set(request.projectRoot, [...(this.httpCreations.get(request.projectRoot) ?? []), now]);
    this.counters.created += 1;
    this.log(
      `[pipeline-trust] created id=${request.id} project=${JSON.stringify(request.projectRoot)} hash8=${request.commandsHash.slice(0, 8)} origin=${request.origin} lines=${request.lines.length}`,
    );
    this.startTimer();
    const view = this.view(request);
    this.emit({ type: "created", request: view });
    return { ok: true, created: true, request: view };
  }

  /** Everything that can refuse a create before keys and bounds: ladder, trust file, disk, hash, store. */
  private async preflight(input: PipelineTrustCreateInput): Promise<Derived> {
    const ineligible = this.checkEligibility(input.origin);
    if (ineligible) return { ok: false, code: ineligible };
    // An HTTP create must name the trust file (fail closed); a WS open has none to compare.
    if ((input.origin === "http" || input.trustFile !== undefined) && !this.sameTrustFile(input.trustFile)) {
      return { ok: false, code: "other_trust_file" };
    }
    const derived = await this.derive(input.canonCwd);
    if (!derived.ok) return derived;
    if (input.suppliedHash !== undefined && input.suppliedHash !== derived.commandsHash) return { ok: false, code: "hash_mismatch" };
    if (this.core.isTrusted(derived.mainRoot, derived.commandsHash)) return { ok: false, code: "already_trusted" };
    return derived;
  }

  /** Slots (HTTP pool / human pool, a superseded request frees its slot) then the HTTP per-root rate. */
  private checkBounds(origin: PipelineTrustOrigin, projectRoot: string, older: Stored | undefined, now: number): PipelineTrustRefusal | null {
    const cap = origin === "http" ? PIPELINE_TRUST_HTTP_SLOTS : PIPELINE_TRUST_HUMAN_SLOTS;
    const used = [...this.pending.values()].filter((r) => r.origin === origin && r !== older).length;
    if (used >= cap) return { ok: false, code: "slots_full" };
    if (origin !== "http") return null;
    const recent = (this.httpCreations.get(projectRoot) ?? []).filter((t) => now - t <= PIPELINE_TRUST_RATE_WINDOW_MS);
    if (recent.length === 0) this.httpCreations.delete(projectRoot);
    else this.httpCreations.set(projectRoot, recent);
    if (recent.length >= PIPELINE_TRUST_RATE_MAX) {
      return { ok: false, code: "rate_limited", retryAfterMs: recent[0] + PIPELINE_TRUST_RATE_WINDOW_MS - now };
    }
    return null;
  }

  /** `realpath(trustFile)` must equal `realpath(trustFilePath())` (missing tails resolved through the nearest ancestor). */
  private sameTrustFile(trustFile: string | undefined): boolean {
    if (typeof trustFile !== "string" || trustFile === "" || trustFile.includes("\0") || !path.isAbsolute(trustFile)) return false;
    return realpathLoose(trustFile, this.realpath) === realpathLoose(this.core.trustFilePath(), this.realpath);
  }

  /** Bounded resolve → mainRoot (fail closed) → hash + lines. Used by create, status and the approve re-verify. */
  private async derive(cwd: string): Promise<Derived> {
    let resolved: Pick<trustCore.Resolved, "projectRoot" | "commandsHash">;
    try {
      resolved = this.core.resolveConfigIn(cwd);
    } catch (e) {
      if (e instanceof trustCore.ConfigError) {
        return e.exitCode === 3 ? { ok: false, code: "no_config" } : { ok: false, code: "config_invalid", lines: [...e.lines] };
      }
      return { ok: false, code: "config_invalid", lines: [e instanceof Error ? e.message : "cannot resolve the config"] };
    }
    let mainRoot: string;
    try {
      mainRoot = await this.core.findMainRootAsync(resolved.projectRoot);
    } catch {
      return { ok: false, code: "git_unavailable" }; // timeout, error or empty answer: never a fallback to projectRoot
    }
    return {
      ok: true,
      projectRoot: resolved.projectRoot,
      mainRoot,
      commandsHash: resolved.commandsHash,
      lines: this.core.describeTrusted(resolved),
    };
  }

  // ── status (design D7) ─────────────────────────────────────────────────────

  async status(canonCwd: string): Promise<PipelineTrustStatus> {
    const d = await this.derive(canonCwd);
    if (d.ok) {
      return { ok: true, hasConfig: true, valid: true, trusted: this.core.isTrusted(d.mainRoot, d.commandsHash), projectRoot: d.projectRoot, mainRoot: d.mainRoot };
    }
    if (d.code === "git_unavailable") return { ok: false, code: "git_unavailable" };
    return { ok: true, hasConfig: d.code === "config_invalid", valid: false, trusted: false, projectRoot: null, mainRoot: null };
  }

  // ── settle ─────────────────────────────────────────────────────────────────

  /**
   * D3 order: pending → ladder → not native-only → exact phrase → re-admit + re-resolve
   * (`hash_mismatch` on any change) → `recordTrust(mainRoot, hash)`. A refusal leaves the request pending.
   */
  async approve(id: string, phrase: string, via: PipelineTrustVia): Promise<PipelineTrustSettleResult> {
    const refuse = (code: PipelineTrustCode): PipelineTrustRefusal => {
      this.counters.refused += 1;
      this.log(`[pipeline-trust] refused id=${id} via=${via} reason=${code}`);
      return { ok: false, code };
    };
    const r = this.lookupPending(id);
    if (!r.ok) return refuse(r.code);
    const request = r.request;
    if (request.settling) return refuse("not_pending");

    const ineligible = this.checkEligibility("ws");
    if (ineligible) return refuse(ineligible);
    if (this.nativeOnly()) return refuse("native_only");
    if (phrase !== pipelineTrustPhrase(request.commandsHash)) return refuse("phrase");

    request.settling = true;
    try {
      const stale = await this.reverify(request);
      if (stale) return refuse(stale);
      // The awaits let the clock or another path settle the request: first terminal transition wins.
      this.sweep();
      if (request.state !== "pending") return refuse(request.state === "expired" ? "expired" : "not_pending");
      try {
        await this.core.recordTrust(request.mainRoot, request.commandsHash);
      } catch {
        return refuse("write_failed");
      }
      this.finish(request, "approved", via);
      return { ok: true, request: this.view(request) };
    } finally {
      request.settling = false;
    }
  }

  /** Re-admit the stored `projectRoot`, re-resolve from disk: a refusal code when anything moved, else `null`. */
  private async reverify(request: Stored): Promise<PipelineTrustCode | null> {
    let admitted = false;
    try {
      admitted = await this.deps.readmit(request.projectRoot);
    } catch {
      admitted = false;
    }
    if (!admitted) return "cwd_not_admitted";
    const fresh = await this.derive(request.projectRoot);
    if (!fresh.ok) return fresh.code === "git_unavailable" ? "git_unavailable" : "hash_mismatch";
    return fresh.commandsHash !== request.commandsHash || fresh.mainRoot !== request.mainRoot ? "hash_mismatch" : null;
  }

  deny(id: string, via: PipelineTrustVia): PipelineTrustSettleResult {
    const r = this.lookupPending(id);
    if (!r.ok) {
      this.counters.refused += 1;
      this.log(`[pipeline-trust] refused id=${id} via=${via} reason=${r.code}`);
      return r;
    }
    this.finish(r.request, "denied", via);
    return { ok: true, request: this.view(r.request) };
  }

  // ── native (Electron main) ─────────────────────────────────────────────────

  /** Every pending request with only the server-derived fields main renders. */
  nativePending(): PipelineTrustNativeRequest[] {
    this.sweep();
    return [...this.pending.values()].map(({ id, projectRoot, mainRoot, commandsHash, lines, createdAt, expiresAt }) => ({
      id,
      projectRoot,
      mainRoot,
      commandsHash,
      lines: [...lines],
      createdAt,
      expiresAt,
    }));
  }

  /** Main's report. Writes no trust: `trusted` needs the store to already hold the hash; `denied` only ends the request. */
  markNativeResult(id: string, result: "trusted" | "denied"): PipelineTrustSettleResult {
    const r = this.lookupPending(id);
    if (!r.ok) return r;
    if (result === "trusted") {
      if (!this.core.isTrusted(r.request.mainRoot, r.request.commandsHash)) return { ok: false, code: "not_trusted" };
      this.finish(r.request, "approved", "native");
    } else {
      this.finish(r.request, "denied", "native");
    }
    return { ok: true, request: this.view(r.request) };
  }

  // ── internals ──────────────────────────────────────────────────────────────

  private lookupPending(id: string): { ok: true; request: Stored } | { ok: false; code: "not_found" | "not_pending" | "expired" } {
    this.sweep();
    const live = this.pending.get(id);
    if (live) return { ok: true, request: live };
    const done = this.ended.get(id);
    if (!done) return { ok: false, code: "not_found" };
    return { ok: false, code: done.state === "expired" ? "expired" : "not_pending" };
  }

  /** The single terminal transition: first wins (a non-pending request is left alone). */
  private finish(r: Stored, state: PipelineTrustTerminalState, via: string): void {
    if (r.state !== "pending") return;
    r.state = state;
    r.endedAt = Date.now();
    this.pending.delete(r.id);
    this.keys.delete(keyOf(r.projectRoot, r.commandsHash));
    this.ended.set(r.id, r);
    this.counters[state] += 1;
    this.log(`[pipeline-trust] settled id=${r.id} state=${state} via=${via}`);
    if (this.pending.size === 0) this.stopTimer();
    this.emit({ type: "state", id: r.id, state, request: this.view(r) });
  }

  /** Lazy expiry + terminal retention; every read and the observer call it. */
  private sweep(): void {
    const now = Date.now();
    for (const r of [...this.pending.values()]) if (now >= r.expiresAt) this.finish(r, "expired", "ttl");
    for (const [id, r] of this.ended) if (r.endedAt !== undefined && now - r.endedAt > PIPELINE_TRUST_ENDED_KEEP_MS) this.ended.delete(id);
  }

  /** D6: trust written by any path (terminal, Electron, another dashboard) settles the request. */
  private observe(): void {
    this.sweep();
    for (const r of [...this.pending.values()]) {
      let trusted = false;
      try {
        trusted = this.core.isTrusted(r.mainRoot, r.commandsHash);
      } catch {
        trusted = false;
      }
      if (trusted) this.finish(r, "approved", "observed");
    }
  }

  private startTimer(): void {
    if (this.timer) return;
    this.timer = setInterval(() => this.observe(), this.deps.observeMs ?? PIPELINE_TRUST_OBSERVE_MS);
    this.timer.unref?.();
  }

  private stopTimer(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = undefined;
  }

  private payload(r: Stored): PipelineTrustRequestPayload {
    return {
      id: r.id,
      projectRoot: r.projectRoot,
      mainRoot: r.mainRoot,
      commandsHash: r.commandsHash,
      lines: [...r.lines],
      createdAt: r.createdAt,
      expiresAt: r.expiresAt,
      nativeOnly: this.nativeOnly(),
    };
  }

  private view(r: Stored): PipelineTrustView {
    return { ...this.payload(r), state: r.state, origin: r.origin, ...(r.endedAt !== undefined ? { endedAt: r.endedAt } : {}) };
  }

  private emit(e: PipelineTrustChange): void {
    for (const l of [...this.listeners]) {
      try {
        l(e);
      } catch (err) {
        this.log(`[pipeline-trust] listener failed: ${err instanceof Error ? err.message : String(err)}`);
      }
    }
  }

  private log(line: string): void {
    (this.deps.log ?? console.log)(line);
  }
}
