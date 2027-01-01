/**
 * What an engine's own fake transport must offer, so the conformance suite can drive
 * it: each engine ships one at `engines/<id>/test-support/harness.ts`.
 * See change: add-dictation-plugin (design D2).
 */
import type { AssetCache, EngineClient, EngineRequest } from "../../shared/contract.js";

/** The far side of an open engine: what the provider or the worker sends. Words carry no surrounding spaces. */
export interface EngineRemote {
  partial(words: string): void;
  final(words: string): void;
  /** Re-decodes all finals as part of finishing. Null: this engine never does. */
  replaceOnFinish: ((words: string) => void) | null;
  /** Recognition is this far behind. Null: this engine does not report it. */
  backlog: ((seconds: number) => void) | null;
  /** Answer `finish()`: everything recognised. */
  completeFinish(): void;
  /** Let `finish()` run out of time. Null: cannot happen. */
  timeOutFinish: (() => void) | null;
  /** Make the engine give up during speech. */
  breakDown(): void;
  /** Samples received so far. */
  received(): number;
  /** Connections or worker sessions still held. */
  held(): number;
}

export interface EngineHarness {
  client: EngineClient;
  request: EngineRequest;
  prepare(): Promise<unknown>;
  assets: AssetCache;
  /** From now on `open` gets no answer from the far side, until `stall(false)`. */
  stall(on: boolean): void;
  /** The remote of the session opened last. Fake timers are on. */
  remote(): EngineRemote;
  reset(): void;
}
