// Skills feature report, shared by `/context status` (the kernel prints it in every kernel state, right after its
// state line; the skills-only host prints only this) and the once-per-session `[context-manager]` log line
// written at the session's first `turn_start`, after every `before_agent_start` handler of the run.
//   state: `active`, or `stepped-aside` (fewer than 30 visible skills, or pi renders no skills section);
//   catalogue: visible skills after all handlers (`not yet bound` before the first run);
//   pinned: resolved (installed) and missing names; hint: on/off; each with the layer that set it.
// See change: add-context-manager-skill-search (design D2, D10; task 7.1).
import { resolveSkills, type SkillsConfig } from "../config.js";
import { applies, visibleSkills } from "./section.js";
import { peekSession } from "./session.js";

interface Facts {
  settings: SkillsConfig;
  /** Visible catalogue size, undefined until a run bound its options. */
  catalogue?: number;
  state: "active" | "stepped-aside";
  resolved: string[];
  missing: string[];
}

function factsOf(sessionManager: object, cwd: string): Facts {
  const session = peekSession(sessionManager);
  const settings = session?.settings ?? resolveSkills(cwd);
  const options = session?.options;
  if (!options) return { settings, state: "active", resolved: [], missing: [] };
  const visible = visibleSkills(options);
  const names = new Set(visible.map((s) => s.name));
  return {
    settings,
    catalogue: visible.length,
    state: applies(options) ? "active" : "stepped-aside",
    resolved: settings.pinned.filter((n) => names.has(n)),
    missing: settings.pinned.filter((n) => !names.has(n)),
  };
}

const list = (names: string[]): string => (names.length ? names.join(", ") : "none");

/** The status block lines (no trailing registry line): one `skills:` line when off, the full block when on. */
export function skillsStatusLines(sessionManager: object, cwd: string): string[] {
  const f = factsOf(sessionManager, cwd);
  const { sources } = f.settings;
  if (!f.settings.enabled) return [`skills: disabled (${sources.enabled})`];
  const pinned = f.catalogue === undefined ? `  pinned: ${list([...f.settings.pinned])} (${sources.pinned})` : `  pinned: ${list(f.resolved)} (${sources.pinned}); missing: ${list(f.missing)}`;
  return [
    `skills: ${f.state} (${sources.enabled})`,
    `  catalogue: ${f.catalogue === undefined ? "not yet bound" : `${f.catalogue} visible`}`,
    pinned,
    `  hint: ${f.settings.hint ? "on" : "off"} (${sources.hint})`,
  ];
}

/** The once-per-session log line, or undefined when the feature is off for the session. */
export function skillsLogLine(sessionManager: object, cwd: string): string | undefined {
  const f = factsOf(sessionManager, cwd);
  if (!f.settings.enabled) return undefined;
  const { sources } = f.settings;
  return `[context-manager] skills: ${f.state} (${sources.enabled}); catalogue ${f.catalogue ?? 0} visible; pinned ${list(f.resolved)} (${sources.pinned}), missing ${list(f.missing)}; hint ${f.settings.hint ? "on" : "off"} (${sources.hint})`;
}
