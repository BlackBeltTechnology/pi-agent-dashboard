/** Load a scope's problems with the reader's screen context and local outcomes. */
import { homedir } from "node:os";
import { globalScopeRoot, gitInfo, projectScopeRoot } from "./env.js";
import { outcomesDirFor } from "./outcome-store.js";
import { deriveProblems, outcomeDirLookup, type ProblemView } from "./problems.js";
import { readScope, type ScopeData } from "./store.js";
import type { Scope } from "./types.js";

export interface LoadedScope {
  scope: Scope;
  root: string;
  /** toplevel (project) or agent dir (global) — the delivery key. */
  scopeKey: string;
  label: string;
  data: ScopeData;
  problems: ProblemView[];
  outcomesDir: string;
}

export function loadScope(scope: Scope, opts: { agentDir: string; toplevel?: string; homeDir?: string }): LoadedScope {
  const root = scope === "global" ? globalScopeRoot(opts.agentDir) : projectScopeRoot(String(opts.toplevel));
  const commonDir = scope === "project" && opts.toplevel ? gitInfo(opts.toplevel)?.commonDir : undefined;
  const outcomesDir = outcomesDirFor(opts.agentDir, scope, commonDir);
  const data = readScope(root);
  const problems = deriveProblems(data, {
    screen: { homeDir: opts.homeDir ?? homedir(), agentDir: opts.agentDir, toplevel: opts.toplevel },
    outcomes: outcomeDirLookup([outcomesDir]),
  });
  return {
    scope,
    root,
    scopeKey: scope === "global" ? opts.agentDir : String(opts.toplevel),
    label: scope === "global" ? "global scope" : `project scope (${(opts.toplevel ?? "").split(/[\\/]/).pop()})`,
    data,
    problems,
    outcomesDir,
  };
}
