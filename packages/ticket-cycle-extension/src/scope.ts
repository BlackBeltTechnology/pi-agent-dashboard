/** Which tickets tree a call works on (design D3). The API reads nothing from the process, so the tool decides. */
import { resolve } from "node:path";

export interface Scope {
  /** Absolute. */
  root: string;
  mode: "git" | "tree";
  /** Where the choice came from; shown in `details`. */
  rootMode: "git" | "TIX_ROOT";
}

/** Read on every call. An empty `TIX_ROOT` counts as not set. */
export function ticketScope(cwd: string): Scope {
  const root = process.env.TIX_ROOT;
  return root ? { root: resolve(cwd, root), mode: "tree", rootMode: "TIX_ROOT" } : { root: cwd, mode: "git", rootMode: "git" };
}
