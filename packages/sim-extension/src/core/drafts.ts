/**
 * Unlinked harness-edit drafts (design D6): machine-local, written at edit
 * time (crash- and reload-safe), keyed by worktree toplevel so a draft links
 * into the checkout that holds the edit. Global scope: `state/global/`.
 */
import { rmSync } from "node:fs";
import path from "node:path";
import { draftKeyOfToplevel, GLOBAL_KEY, stateRoot } from "./env.js";
import { ID_RE, newDraftId } from "./ids.js";
import { listJson, readJson, writeJsonAtomic } from "./fsutil.js";
import type { Draft, Provenance, Scope } from "./types.js";

export function draftsDir(agent: string, key: string): string {
  return path.join(stateRoot(agent), key, "unlinked");
}

export function draftKey(scope: Scope, toplevel: string | null | undefined): string {
  if (scope === "global") return GLOBAL_KEY;
  if (!toplevel) throw new Error("project draft needs a toplevel");
  return draftKeyOfToplevel(toplevel);
}

export function writeDraft(
  agent: string,
  key: string,
  d: { path: string; scope: Scope; tool: string; sessionId?: string; provenance: Provenance },
): Draft {
  const draft: Draft = { id: newDraftId(), at: new Date().toISOString(), ...d };
  writeJsonAtomic(path.join(draftsDir(agent, key), `${draft.id}.json`), draft);
  return draft;
}

export function listDrafts(agent: string, key: string): Draft[] {
  const out: Draft[] = [];
  for (const f of listJson(draftsDir(agent, key))) {
    const d = readJson<Draft>(f);
    if (d && typeof d.id === "string" && ID_RE.test(d.id) && typeof d.path === "string") out.push(d);
  }
  return out;
}

export function readDraft(agent: string, key: string, id: string): Draft | undefined {
  if (!ID_RE.test(id) || !id.startsWith("d-")) return undefined;
  return readJson<Draft>(path.join(draftsDir(agent, key), `${id}.json`));
}

export function deleteDraft(agent: string, key: string, id: string): boolean {
  if (!ID_RE.test(id) || !id.startsWith("d-")) return false;
  const f = path.join(draftsDir(agent, key), `${id}.json`);
  const existed = readJson(f) !== undefined;
  rmSync(f, { force: true });
  return existed;
}

/** A record in the same session + scope listing a path deletes that path's drafts. */
export function resolveDrafts(agent: string, key: string, sessionId: string | undefined, files: readonly string[]): number {
  let n = 0;
  const set = new Set(files);
  for (const d of listDrafts(agent, key)) {
    if (d.sessionId === sessionId && set.has(d.path) && deleteDraft(agent, key, d.id)) n++;
  }
  return n;
}
