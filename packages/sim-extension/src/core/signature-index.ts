/**
 * Per-project signature index written by the observer (design D7) and read by
 * the record-time frequency check (D5). One small JSON file; reading it never
 * touches session JSONL.
 */
import path from "node:path";
import { stateRoot } from "./env.js";
import { readJson, writeJsonAtomic } from "./fsutil.js";

export interface SignatureIndex {
  /** Finished sessions of the project, oldest first: signatures seen in each. */
  sessions: Array<{ endedAt: string; signatures: string[] }>;
}

export const cacheRoot = (agent: string): string => path.join(stateRoot(agent), "cache");
export const signatureIndexPath = (agent: string, projectKey: string): string =>
  path.join(cacheRoot(agent), `index-${projectKey}.json`);

export function readSignatureIndex(agent: string, projectKey: string): SignatureIndex | undefined {
  return readJson<SignatureIndex>(signatureIndexPath(agent, projectKey));
}

export function writeSignatureIndex(agent: string, projectKey: string, idx: SignatureIndex): void {
  writeJsonAtomic(signatureIndexPath(agent, projectKey), idx);
}

/** `seen` of the last `n` cached sessions contain `signature`; undefined without a cache. */
export function signatureFrequency(
  agent: string,
  projectKey: string,
  signature: string,
  n: number,
): { seen: number; of: number } | undefined {
  const idx = readSignatureIndex(agent, projectKey);
  if (!idx || !Array.isArray(idx.sessions)) return undefined;
  const last = idx.sessions.slice(-n);
  return { seen: last.filter((s) => s.signatures.includes(signature)).length, of: last.length };
}
