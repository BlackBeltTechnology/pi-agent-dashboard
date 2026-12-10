// The pinned block that replaces pi's skill index, and the render-time accessor on
// `systemPromptOptions.sections.skills` that delivers it (design D2, D5).
//   - The accessor is enumerable and configurable, installed only when `sections.skills` is unset. Its getter
//     renders from the LIVE `systemPromptOptions.skills`, so a later handler's splice or reassignment is seen
//     (pi's final normalise spread reads the accessor after every handler). Its setter replaces the accessor
//     with the assigned value, so a later writer wins.
//   - Step aside (getter returns ""; pi's own section stays): fewer than SKILLS_MIN_CATALOGUE visible skills,
//     or pi would render no skills section (no declared reader and neither `read` nor `bash` selected).
//     The check runs on every read, before the memo.
// See change: add-context-manager-skill-search (tasks 4.1, 4.2).
import { createHash } from "node:crypto";
import type { PromptOptionsLike } from "./session.js";

export interface SkillEntry {
  name: string;
  description?: string;
  filePath: string;
  disableModelInvocation?: boolean;
}

/** Below this many visible skills the feature leaves pi's index alone. */
export const SKILLS_MIN_CATALOGUE = 30;
/** Pinned descriptions are cut to this many characters. */
export const PINNED_DESC_MAX = 110;

/** Skills the model may use: `disable-model-invocation` ones are excluded everywhere. */
export const visibleSkills = (opts: PromptOptionsLike): SkillEntry[] => (opts.skills ?? []).filter((s) => !s.disableModelInvocation);

/** pi renders a skills section only with a reader: declared read/bash, or read/bash selected but hidden ("indirect"). */
export function piRendersSkills(opts: PromptOptionsLike): boolean {
  const selected = opts.selectedTools ?? ["read", "bash", "edit", "write"];
  const hidden = opts.hiddenTools ?? [];
  const declared = selected.filter((t) => !hidden.includes(t));
  return ["read", "bash"].some((t) => declared.includes(t) || selected.includes(t));
}

/** True when the feature applies to this options object. */
export const applies = (opts: PromptOptionsLike): boolean => piRendersSkills(opts) && visibleSkills(opts).length >= SKILLS_MIN_CATALOGUE;

const oneLine = (s: string | undefined): string => (s ?? "").replace(/\s+/g, " ").trim();

/** The pinned block: catalogue size, the `skill_search` pointer and the installed pinned skills in pin order. */
export function renderBlock(skills: SkillEntry[], pinned: readonly string[]): string {
  const byName = new Map<string, SkillEntry>();
  for (const s of skills) if (!byName.has(s.name)) byName.set(s.name, s);
  const lines = [
    `This session has ${skills.length} skills. The full index is not listed here: call the \`skill_search\` tool with a short task query to find a skill, then read the SKILL.md file it names.`,
    "Pinned skills:",
  ];
  for (const name of pinned) {
    const s = byName.get(name);
    if (s) lines.push(`- ${s.name}: ${oneLine(s.description).slice(0, PINNED_DESC_MAX)} (${s.filePath})`);
  }
  return lines.join("\n");
}

const hashOf = (skills: SkillEntry[], pinned: readonly string[]): string => {
  const h = createHash("sha1");
  for (const s of skills) h.update(`${s.name}\u0000${s.description ?? ""}\u0000${s.filePath}\u0001`);
  h.update(`\u0002${pinned.join("\u0000")}`);
  return h.digest("hex");
};

/** Install the accessor on `opts.sections.skills` unless a value is already set; true when installed. */
export function installSection(opts: PromptOptionsLike, pinned: readonly string[]): boolean {
  const sections = (opts.sections ??= {});
  if (sections.skills !== undefined) return false;
  let memo: { key: string; text: string } | undefined;
  Object.defineProperty(sections, "skills", {
    enumerable: true,
    configurable: true,
    get(): string {
      if (!applies(opts)) return "";
      const skills = visibleSkills(opts);
      const key = hashOf(skills, pinned);
      if (memo?.key !== key) memo = { key, text: renderBlock(skills, pinned) };
      return memo.text;
    },
    set(value: string) {
      Object.defineProperty(sections, "skills", { value, writable: true, enumerable: true, configurable: true });
    },
  });
  return true;
}
