/**
 * Turn an unlinked draft into an attempt (`trust: "user"`) or dismiss it —
 * shared by `pi-sim link/dismiss` and the plugin routes (design D6). Goes
 * through `createAttempt`, so every validation and the write-time screen apply;
 * the draft is deleted only after the attempt is written.
 */
import path from "node:path";
import { createAttempt, type CreateResult } from "./attempt.js";
import { deleteDraft, draftKey, listDrafts, readDraft } from "./drafts.js";
import { gitInfo, GLOBAL_KEY } from "./env.js";
import type { Draft, Prediction } from "./types.js";

export interface LinkInput {
  problem: { name?: string; description?: string; id?: string };
  rationale: string;
  what?: string;
  predicted: Prediction[];
}

/** Draft keys visible from `cwd`: its toplevel's (if any) and global. */
export function draftKeysFor(cwd: string): string[] {
  const g = gitInfo(cwd);
  return g ? [draftKey("project", g.toplevel), GLOBAL_KEY] : [GLOBAL_KEY];
}

export function findDraft(agent: string, cwd: string, id: string): { draft: Draft; key: string } | undefined {
  for (const key of draftKeysFor(cwd)) {
    const d = readDraft(agent, key, id);
    if (d) return { draft: d, key };
  }
  return undefined;
}

export function listDraftsFor(agent: string, cwd: string): Array<Draft & { key: string }> {
  return draftKeysFor(cwd).flatMap((key) => listDrafts(agent, key).map((d) => ({ ...d, key })));
}

/** File argument for `createAttempt` that re-classifies to the draft's normalised key. */
function draftFileArg(d: Draft, agent: string, cwd: string): string {
  if (d.path.startsWith("skill:")) return d.path;
  if (d.scope === "global") return path.join(agent, d.path);
  const g = gitInfo(cwd);
  return g ? path.join(g.toplevel, d.path) : d.path;
}

export function linkDraft(
  agent: string,
  cwd: string,
  draftId: string,
  input: LinkInput,
  opts: { homeDir?: string } = {},
): CreateResult {
  const found = findDraft(agent, cwd, draftId);
  if (!found) throw new Error(`unknown draft ${draftId}`);
  const { draft, key } = found;
  const res = createAttempt(
    {
      problem: input.problem,
      what: input.what?.trim() || `${draft.tool} ${draft.path}`,
      files: [draftFileArg(draft, agent, cwd)],
      rationale: input.rationale,
      predicted: input.predicted,
    },
    {
      cwd,
      agentDir: agent,
      homeDir: opts.homeDir,
      trust: "user",
      provenance: {
        model: draft.provenance.model,
        provider: draft.provenance.provider,
        sessionId: draft.sessionId,
        piVersion: draft.provenance.piVersion,
        // The edit's git facts, not the link-time cwd's (S7).
        headSha: draft.provenance.headSha,
        branch: draft.provenance.branch,
        cwdRel: draft.provenance.cwdRel,
      },
    },
  );
  deleteDraft(agent, key, draftId);
  return res;
}

export function dismissDraft(agent: string, cwd: string, draftId: string): boolean {
  const found = findDraft(agent, cwd, draftId);
  return found ? deleteDraft(agent, found.key, draftId) : false;
}

/** `err:<tool>:<class>` → signature, `oracle:<cmd>` (or any other text) → oracle. */
export function parsePrediction(spec: string): Prediction {
  const s = spec.trim();
  if (s.startsWith("err:")) return { kind: "signature", value: s };
  return { kind: "oracle", value: s.startsWith("oracle:") ? s.slice(7).trim() : s };
}
