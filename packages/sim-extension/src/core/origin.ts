/**
 * Where a note's content comes from (redesign-sim-page-and-agent-checks, design D7). Recording an attempt
 * stores the hash of its content on this machine; "recorded here" = the stored file still has that content.
 */
import { createHash } from "node:crypto";
import path from "node:path";
import { projectKeyOfCommonDir, stateRoot } from "./env.js";
import { readJson, writeJsonAtomic } from "./fsutil.js";
import type { Attempt } from "./types.js";

/** JSON with sorted keys, so formatting and key order don't change the hash. */
const canonical = (value: unknown): string =>
  JSON.stringify(value, (_k, v) =>
    v && typeof v === "object" && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : 1))) : v,
  );

export const contentHash = (a: Attempt): string => createHash("sha256").update(canonical(a)).digest("hex");

const originFile = (agent: string, commonDir: string, attempt: string): string =>
  path.join(stateRoot(agent), projectKeyOfCommonDir(commonDir), "local", `${attempt}.json`);

export function writeOrigin(agent: string, commonDir: string, a: Attempt): void {
  writeJsonAtomic(originFile(agent, commonDir, a.id), { sha256: contentHash(a) });
}

/** True when this machine recorded exactly this content; unknown origin is false. */
export const recordedHere = (agent: string, commonDir: string, a: Attempt): boolean =>
  readJson<{ sha256?: unknown }>(originFile(agent, commonDir, a.id))?.sha256 === contentHash(a);
