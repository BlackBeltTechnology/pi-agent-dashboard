// The per-prompt skills hint (design D3, D6): up to 3 non-pinned skill names that may fit the user's prompt,
// ranked on name and description only (never body snippets, so no SKILL.md of a skill a later guard removes is
// read), computed at the context manager's `before_agent_start` handler time from `systemPromptOptions.skills`
// as it stands then. Delivered as one hidden, persisted `context-manager` message item (id `skills-hint`):
//   - kernel `active` → built into the kernel's single message by `injection.ts` (kind `hint`, 300-char budget
//     outside the cue budget, omitted when the message is displayed);
//   - any other state → `hintMessage()` returns the one message from the skills body.
// Guard-order leak, accepted (D3): a guard registered AFTER the context manager may hide a skill the hint names.
// See change: add-context-manager-skill-search (tasks 6.1, 6.2).

import { rank, type Skill } from "./rank.js";
import { applies, visibleSkills } from "./section.js";
import { type PromptOptionsLike, sessionOf } from "./session.js";

/** Prototype floor, calibrated before ship (design D6, task 6.12). */
export const HINT_MIN_SCORE = 6.0;
export const HINT_MAX_NAMES = 3;
export const HINT_MAX_CHARS = 300;
export const HINT_MIN_WORDS = 6;
export const HINT_QUERY_CHARS = 300;
export const HINT_ITEM_ID = "skills-hint";

const PREFIX = "Skills that may fit this request: ";
const SUFFIX = ". Use skill_search to find and load one.";

/** Names for the hint text, as many as fit HINT_MAX_CHARS. */
function render(names: string[]): string | undefined {
  for (let n = names.length; n > 0; n--) {
    const text = `${PREFIX}${names.slice(0, n).join(", ")}${SUFFIX}`;
    if (text.length <= HINT_MAX_CHARS) return text;
  }
  return undefined;
}

/** The hint text for `prompt` over `opts.skills`, or undefined. Pure: no session state. */
export function computeHint(opts: PromptOptionsLike, prompt: string, pinned: readonly string[], floor: number = HINT_MIN_SCORE): string | undefined {
  const trimmed = prompt.trim();
  if (trimmed.split(/\s+/).filter(Boolean).length < HINT_MIN_WORDS) return undefined;
  if (trimmed.startsWith("/") || trimmed.includes("<skill name=")) return undefined; // slash command, or pi-expanded skill invocation
  if (!applies(opts)) return undefined;
  const catalogue: Skill[] = visibleSkills(opts).map((s) => ({ name: s.name, description: s.description ?? "", filePath: s.filePath }));
  const hits = rank(trimmed.slice(0, HINT_QUERY_CHARS), catalogue, catalogue.length);
  const names = hits.filter((h) => h.score >= floor && !pinned.includes(h.skill.name)).map((h) => h.skill.name);
  return render(names.slice(0, HINT_MAX_NAMES));
}

/** The session's hint for one run, or undefined when any skip rule applies (settings, run kind, forced prompt, step-aside, prompt shape). */
export function hintFor(sessionManager: object, cwd: string, event: Record<string, unknown>): string | undefined {
  if (event.messageType !== "user" || typeof event.prompt !== "string") return undefined;
  const opts = event.systemPromptOptions as PromptOptionsLike | undefined;
  if (!opts || typeof opts !== "object" || opts.forceSystemPrompt !== undefined) return undefined;
  const { settings } = sessionOf(sessionManager, cwd);
  if (!settings.enabled || !settings.hint) return undefined;
  return computeHint(opts, event.prompt, settings.pinned);
}

/** The single `context-manager` message for a run whose kernel does not deliver (disabled, refused, skills-only). */
export function hintMessage(sessionManager: object, cwd: string, event: Record<string, unknown>): { message: { customType: "context-manager"; content: string; display: false; details: { ids: string[] } } } | undefined {
  const text = hintFor(sessionManager, cwd, event);
  if (!text) return undefined;
  return { message: { customType: "context-manager", content: text, display: false, details: { ids: [HINT_ITEM_ID] } } };
}
