/**
 * The speech-engine contract, both halves (design D2). An engine is a descriptor
 * (`shared/engines/<id>.ts`), a client half (`client/engines/<id>/`) and a server
 * half (`server/engines/<id>.ts`), plus one entry in the client list and one in the
 * server list. Host code never branches on an engine id and treats a ticket as
 * opaque JSON. See change: add-dictation-plugin.
 */

/** A file the dashboard server downloads, verifies and serves for an on-device engine. */
export interface EngineAsset {
  name: string;
  bytes: number;
  sha256: string;
  /** Pinned download source. */
  url: string;
}

export type EngineSettingField =
  /** Write-only; stored in the encrypted credential store. `env`: read from the server environment when none is stored. */
  | { kind: "secret"; key: string; label: string; hint?: string; env?: string }
  | { kind: "text"; key: string; label: string; hint?: string }
  | { kind: "select"; key: string; label: string; options: readonly { value: string; label: string }[] };

/**
 * Plain data, bundled into the client and read by the server. Engines get their audio from the
 * host, which may replay it faster than real time: a recogniser that opens the microphone itself
 * (e.g. the browser's own) does not fit this contract.
 */
export interface EngineDescriptor {
  id: string;
  label: string;
  processing: "cloud" | "on-device";
  /** BCP-47 codes. */
  languages: readonly string[];
  /** Several languages in one dictation. */
  mixesLanguages: boolean;
  acceptsHints: boolean;
  /** English sentences shown in settings before the user picks the engine. */
  notes: readonly string[];
  settings: readonly EngineSettingField[];
  /** Language → files the host installs and serves. */
  assets?: Readonly<Record<string, readonly EngineAsset[]>>;
}

/** What the engine's server half may report about why it cannot be used. */
export type EngineProblem =
  | "store-locked"
  | "key-refused"
  | "key-lacks-permission"
  | "install-failed"
  | "provider-unreachable"
  | "quota-exceeded";

export interface EngineStatus {
  state: "ready" | "needs-key" | "needs-install" | "installing" | "error";
  reason?: EngineProblem;
  /** Shown as is, for cases without a reason code. */
  message?: string;
  keySource?: "store" | "environment";
}

export interface EngineRequest {
  /** Main language first; more only if the engine mixes languages. */
  languages: readonly string[];
  /** Values of this engine's `select` and `text` fields. */
  settings: Readonly<Record<string, string>>;
}

// ── Client half ─────────────────────────────────────────────────────────────

export type EngineErrorCode = "auth" | "network" | "quota" | "unsupported" | "internal";

/** Thrown by `open` / `finish`; any other error counts as `internal`. */
export class EngineError extends Error {
  readonly code: EngineErrorCode;
  constructor(code: EngineErrorCode, message: string = code) {
    super(message);
    this.code = code;
    this.name = "EngineError";
  }
}

/** Recognised text that will not change, unless a later `replace` says so. Segments are joined verbatim: `text` carries its own leading space. */
export interface FinalSegment {
  id: string;
  text: string;
  startMs: number;
  endMs: number;
}

export type EngineEvent =
  /** Replaces the previous partial. A `final` does not clear it: send an empty partial. */
  | { type: "partial"; text: string }
  | { type: "final"; segment: FinalSegment }
  /** The engine decoded its finals again: these replace all earlier ones. */
  | { type: "replace"; segments: readonly FinalSegment[] }
  /** How far recognition is behind the audio. */
  | { type: "backlog"; seconds: number }
  /** The engine gave up. Nothing may follow. */
  | { type: "error"; code: EngineErrorCode };

export interface EngineSession {
  /** Mono, 16 kHz, [-1, 1]. The array must not be changed afterwards. */
  push(frame: Float32Array): void;
  /**
   * Recognise everything pushed so far. Must settle: the engine owns its time limits, and after an
   * abort the host no longer listens. `complete: true`: all text was sent as finals, a leftover
   * partial is dropped. `complete: false`: the last words may be missing; the partial is kept.
   */
  finish(): Promise<{ complete: boolean }>;
}

/** Files an engine needs in the browser; kept in the browser once loaded. */
export interface AssetCache {
  /** A file of the descriptor's `assets`, from the dashboard server. */
  load(name: string, signal?: AbortSignal): Promise<ArrayBuffer>;
  has(name: string): Promise<boolean>;
  /** A file emitted by the client build (its `/assets/…` URL). */
  loadBuilt(url: string, signal?: AbortSignal): Promise<ArrayBuffer>;
  hasBuilt(url: string): Promise<boolean>;
}

export interface EngineOptions<Ticket> extends EngineRequest {
  hints: readonly string[];
  /** A fresh ticket per call, so an engine can reconnect. Rejects with `EngineError`. */
  prepare(): Promise<Ticket>;
  assets: AssetCache;
}

export interface EngineClient<Ticket = unknown> {
  id: string;
  /** On-device engines: can it run now without any request? */
  readyOffline?(req: EngineRequest, assets: AssetCache): Promise<boolean>;
  /** Fetch what `readyOffline` needs. */
  preload?(req: EngineRequest, assets: AssetCache): Promise<void>;
  /**
   * Resolves when the session takes audio. Must settle, also when aborted half-way. Aborting
   * `signal` is the only cancel path: it releases the connection or worker task, and no event may follow.
   */
  open(opts: EngineOptions<Ticket>, sink: (event: EngineEvent) => void, signal: AbortSignal): Promise<EngineSession>;
}

// ── Server half ─────────────────────────────────────────────────────────────

/** Why `prepare` failed, in the closed list clients can explain. */
export class PrepareError extends Error {
  readonly reason: EngineProblem | "needs-key";
  constructor(reason: EngineProblem | "needs-key") {
    super(reason);
    this.reason = reason;
    this.name = "PrepareError";
  }
}

export interface EngineServer<Ticket = unknown> {
  id: string;
  status(req: EngineRequest): Promise<EngineStatus>;
  /** Absent: the engine needs no server to start. Rejects with `PrepareError`. */
  prepare?(req: EngineRequest): Promise<Ticket>;
}

/** What the host gives an engine's server half. */
export interface EngineServerHost {
  /** The value of a `secret` field and where it came from. Rejects with `PrepareError("store-locked")`. */
  secret(key: string): Promise<{ value: string; source: "store" | "environment" } | undefined>;
  /** Install state of the files of `language`. */
  assets(language: string): EngineStatus;
  fetch: typeof fetch;
  now(): number;
}

/** The files `language` needs, or undefined. Own keys only: `language` may come from a request. */
export function assetsFor(descriptor: EngineDescriptor, language: string): readonly EngineAsset[] | undefined {
  const { assets } = descriptor;
  return assets && Object.hasOwn(assets, language) ? assets[language] : undefined;
}
