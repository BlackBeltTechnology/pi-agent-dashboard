/** Machine-local automatic outcomes (design D7): never committed. */
import path from "node:path";
import { GLOBAL_KEY, projectKeyOfCommonDir, stateRoot } from "./env.js";
import { readJson, writeJsonAtomic } from "./fsutil.js";
import type { OutcomeFile } from "./types.js";

export const outcomesDir = (agent: string, key: string): string => path.join(stateRoot(agent), key, "outcomes");

/** Outcome dir for a scope: project → `state/<sha1(commonDir)>/outcomes`, global → `state/global/outcomes`. */
export function outcomesDirFor(agent: string, scope: "project" | "global", commonDir?: string | null): string {
  return outcomesDir(agent, scope === "global" || !commonDir ? GLOBAL_KEY : projectKeyOfCommonDir(commonDir));
}

export function readOutcome(dir: string, aid: string): OutcomeFile | undefined {
  return readJson<OutcomeFile>(path.join(dir, `${aid}.json`));
}

export function writeOutcome(dir: string, file: OutcomeFile): void {
  writeJsonAtomic(path.join(dir, `${file.attempt}.json`), file);
}
