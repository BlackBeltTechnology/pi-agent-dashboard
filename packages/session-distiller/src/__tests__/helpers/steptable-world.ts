/** A throwaway repo-shaped world for step-table integration tests. */
import { existsSync, mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { runStepTable, type StepTableOptions } from "../../steptable.js";
import type { EpisodeRow, StepRow } from "../../types.js";
import { makeArms, REPO } from "./steptable-fixtures.js";

export interface World {
  root: string;
  sessions: string;
  armsDir: string;
  out: string;
  run: (over?: Partial<StepTableOptions>) => ReturnType<typeof runStepTable>;
  steps: () => StepRow[];
  episodes: () => EpisodeRow[];
  report: () => string;
  raw: () => { steps: string; episodes: string };
}

export const DEFAULT_ARMS = { "arms.json": { A: REPO, B: `${REPO}/.worktrees/ab-trimmed` } };

const readJsonl = <T,>(file: string): T[] =>
  readFileSync(file, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l) as T);

export function makeWorld(arms: Record<string, unknown> = DEFAULT_ARMS): World {
  const root = mkdtempSync(path.join(tmpdir(), "steptable-"));
  const sessions = path.join(root, "sessions");
  const armsDir = path.join(root, "arms");
  const out = path.join(root, "out");
  makeArms(armsDir, arms);
  return {
    root,
    sessions,
    armsDir,
    out,
    run: (over = {}) => runStepTable({ sessionsRoot: sessions, outDir: out, repoRoot: REPO, armsDir, minToolCalls: 0, ...over }),
    steps: () => readJsonl<StepRow>(path.join(out, "steps.jsonl")),
    episodes: () => readJsonl<EpisodeRow>(path.join(out, "episodes.jsonl")),
    report: () => readFileSync(path.join(out, "report.md"), "utf8"),
    raw: () => ({
      steps: existsSync(path.join(out, "steps.jsonl")) ? readFileSync(path.join(out, "steps.jsonl"), "utf8") : "",
      episodes: existsSync(path.join(out, "episodes.jsonl")) ? readFileSync(path.join(out, "episodes.jsonl"), "utf8") : "",
    }),
  };
}
