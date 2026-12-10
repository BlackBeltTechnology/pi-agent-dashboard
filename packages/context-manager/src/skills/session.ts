// Per-session skills state: settings fixed at session start (design D10) and the `systemPromptOptions`
// object of the latest run (D2 binding: the options object, not the array). A `WeakMap` keyed by
// `sessionManager`, dropped on `session_shutdown`.
// See change: add-context-manager-skill-search (tasks 4.1, 5.x, 7.x).
import { resolveSkills, type SkillsConfig } from "../config.js";
import type { SkillEntry } from "./section.js";

/** The slice of pi's `systemPromptOptions` the skills feature reads. */
export interface PromptOptionsLike {
  skills?: SkillEntry[];
  sections?: Record<string, string>;
  selectedTools?: string[];
  hiddenTools?: string[];
  forceSystemPrompt?: string;
}

export interface SkillsSession {
  settings: SkillsConfig;
  /** Options object of the session's latest run; `.skills` is read from it at call time. */
  options?: PromptOptionsLike;
  /** Per-session body-snippet cache for the ranker (each path read once). */
  snippets: Map<string, string>;
  /** True once this session registered `skill_search` (lazily at the first event when `session_start` was not seen). */
  toolRegistered: boolean;
  /** True once the once-per-session skills log line was written. */
  logged: boolean;
}

const sessions = new WeakMap<object, SkillsSession>();

/** (Re)start the session: settings resolved once for `cwd`. */
export function startSession(sessionManager: object, cwd: string): SkillsSession {
  const session: SkillsSession = { settings: resolveSkills(cwd), snippets: new Map(), toolRegistered: false, logged: false };
  sessions.set(sessionManager, session);
  return session;
}

/** The session's state; started lazily when `session_start` was not seen (resume paths). */
export function sessionOf(sessionManager: object, cwd: string): SkillsSession {
  return sessions.get(sessionManager) ?? startSession(sessionManager, cwd);
}

export const peekSession = (sessionManager: object): SkillsSession | undefined => sessions.get(sessionManager);

export function releaseSession(sessionManager: object): void {
  sessions.delete(sessionManager);
}
