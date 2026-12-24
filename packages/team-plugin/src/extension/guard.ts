/**
 * Team isolation guard: a deny-first `tool_call` decision plus the skill
 * gates (D9/D10). Pure — the policy comes from the spawn-time env projection,
 * the filesystem is only read to canonicalise path arguments.
 * See change: add-team-plugin, add-team-skill-access.
 */
import path from "node:path";
import { parseSkillBlock, parseSkillCommand } from "@blackbelt-technology/pi-dashboard-shared/skill-block-parser.js";
import { canonicalizeTarget, isPathWithinRoots, resolveToolTargets } from "@blackbelt-technology/pi-dashboard-shared/tool-path-resolve.js";

export type Preset = "chat" | "files" | "full";

export const PRESET_TOOLS: Record<Preset, readonly string[]> = {
  chat: ["read", "grep", "find", "ls"],
  files: ["read", "grep", "find", "ls", "write", "edit"],
  full: ["read", "grep", "find", "ls", "write", "edit", "bash"],
};

/** Mutating tools additionally may not touch VCS / agent-config dirs (a planted hook or `.pi` resource would run for the operator). */
const WRITE_TOOLS = new Set(["write", "edit"]);
const PROTECTED_SEGMENTS = new Set([".git", ".pi", ".claude"]);

/** Tools whose `path` argument is confined to the target root. */
const PATH_TOOLS = new Set(["read", "write", "edit", "grep", "find", "ls"]);

/** Read-only tools may additionally reach into effective skill roots (D9). */
const READONLY_TOOLS = new Set(["read", "grep", "find", "ls"]);

interface SkillRoot {
  /** The catalog name — pi's skill name (D1). */
  name: string;
  /** The granted skill root: the skill directory's realpath (D3). */
  root: string;
}

export interface TeamPolicy {
  preset: Preset;
  /** Target root (project realpath or own workspace). */
  root: string;
  /** Effective skills only (D9): the plugin always sets `PI_EXT_TEAM_SKILLS`, `"[]"` when empty. */
  skills: SkillRoot[];
}

export type Decision = { allow: true } | { allow: false; reason: string };

/** Parse `PI_EXT_TEAM_SKILLS` (D7 transport): a JSON array of `{name, root}`. Anything else ⇒ null (fail closed). */
function parseSkills(raw: string | undefined): SkillRoot[] | null {
  if (typeof raw !== "string") return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!Array.isArray(parsed)) return null;
  const skills: SkillRoot[] = [];
  for (const entry of parsed) {
    if (!entry || typeof entry !== "object") return null;
    const { name, root } = entry as Record<string, unknown>;
    if (typeof name !== "string" || !name) return null;
    if (typeof root !== "string" || !path.isAbsolute(root)) return null;
    skills.push({ name, root });
  }
  return skills;
}

/** Read the policy from `PI_EXT_TEAM_*`; missing / garbage ⇒ null (caller blocks everything). */
export function policyFromEnv(env: Record<string, string | undefined> = process.env): TeamPolicy | null {
  const tools = env.PI_EXT_TEAM_TOOLS;
  const root = env.PI_EXT_TEAM_ROOT;
  if (tools !== "chat" && tools !== "files" && tools !== "full") return null;
  if (typeof root !== "string" || !path.isAbsolute(root)) return null;
  const skills = parseSkills(env.PI_EXT_TEAM_SKILLS);
  if (!skills) return null; // D9: a missing or unparseable skill policy is an unusable policy — no readiness.
  return { preset: tools, root, skills };
}

/**
 * Canonicalise via the shared resolver: realpath the nearest existing ancestor and
 * follow DANGLING symlinks component-wise (hop-bounded). A loop / unresolvable link
 * throws there; mapped to `null` so the caller fails closed. See issue #971.
 */
function canonicalize(p: string): string | null {
  try {
    return canonicalizeTarget(path.resolve(p));
  } catch {
    return null;
  }
}

/** Component-wise containment (shared resolver; never a string prefix). */
function inside(root: string, p: string): boolean {
  return isPathWithinRoots(p, [root]);
}

/**
 * Paths refused outright, as written or behind the `@` an older pi strips: NULs, `~` (never confine-able
 * lexically) and any `scheme:` prefix (≥ 2 chars, so a drive letter stays legal) instead of mirroring every
 * conversion pi might add.
 */
const isRefusedPath = (raw: string): boolean => raw.includes("\0") || /^@?(?:~|[a-zA-Z][a-zA-Z0-9+.-]+:)/.test(raw);

/**
 * Canonical targets of a path argument under both pi path readings (`resolveToolTargets`); `null` = refuse.
 * See change: update-pi-core-1-11-adopt-apis (D8).
 */
function pathTargets(raw: string, root: string, toolName: string): string[] | null {
  if (isRefusedPath(raw)) return null;
  const targets: string[] = [];
  for (const abs of resolveToolTargets(raw, root, toolName)) {
    const target = canonicalize(abs);
    if (target === null) return null;
    targets.push(target);
  }
  return targets;
}

/** Why `target` is off limits for `toolName`, or `undefined`. `root` is canonical. */
function targetRefusal(target: string, root: string, toolName: string, skills: readonly SkillRoot[]): string | undefined {
  if (!inside(root, target)) {
    // D9: outside the target root, a read-only tool may still reach into an effective skill root.
    const inSkillRoot =
      READONLY_TOOLS.has(toolName) &&
      skills.some((s) => {
        const sr = canonicalize(s.root);
        return sr !== null && inside(sr, target);
      });
    if (!inSkillRoot) return "path_outside_root";
  }
  const protectedSegment = path.relative(root, target).split(path.sep).some((seg) => PROTECTED_SEGMENTS.has(seg));
  return WRITE_TOOLS.has(toolName) && protectedSegment ? "protected_path" : undefined;
}

export function decideToolCall(toolName: unknown, input: unknown, policy: TeamPolicy | null): Decision {
  if (!policy) return { allow: false, reason: "policy_unavailable" };
  if (typeof toolName !== "string" || !PRESET_TOOLS[policy.preset].includes(toolName)) {
    return { allow: false, reason: "tool_not_allowed" };
  }
  if (!PATH_TOOLS.has(toolName)) return { allow: true };
  const args = input && typeof input === "object" ? (input as Record<string, unknown>) : {};
  const root = canonicalize(policy.root);
  if (root === null) return { allow: false, reason: "policy_unavailable" };
  for (const v of [args.path, args.file_path].filter((arg) => arg !== undefined)) {
    const targets = typeof v === "string" ? pathTargets(v, root, toolName) : null;
    if (targets === null) return { allow: false, reason: "invalid_path" };
    const refusal = targets.map((t) => targetRefusal(t, root, toolName, policy.skills)).find(Boolean);
    if (refusal) return { allow: false, reason: refusal };
  }
  return { allow: true };
}

/**
 * D10: predicate for the `before_agent_start` filter — keep a listed skill only when its `(name, canonical
 * filePath)` matches a policy entry (`<root>/SKILL.md`), at most one entry per policy slot (the canonical
 * granted skill). A missing policy grants nothing: every skill is filtered out. The returned predicate
 * holds one-shot per-slot state: construct a FRESH predicate per agent start (the handler does) —
 * reusing one across starts would drop every granted skill after the first (audit F3).
 */
export function grantedSkillFilter(policy: TeamPolicy | null): (entry: unknown) => boolean {
  if (!policy) return () => false;
  const slots = policy.skills.map((s) => ({ name: s.name, canonical: canonicalize(path.join(s.root, "SKILL.md")), used: false }));
  return (entry: unknown) => {
    if (!entry || typeof entry !== "object") return false;
    const { name, filePath } = entry as Record<string, unknown>;
    if (typeof name !== "string" || typeof filePath !== "string") return false;
    const canonical = canonicalize(filePath);
    if (canonical === null) return false;
    const slot = slots.find((s) => !s.used && s.name === name && s.canonical === canonical);
    if (!slot) return false;
    slot.used = true;
    return true;
  };
}

/**
 * D10/D13: is this user input refused? An ungranted `/skill:<name>` command, or a `<skill …>` envelope whose
 * canonical location lies outside every effective skill root. A missing policy fails closed: every skill
 * command and every envelope is refused; plain text still continues. The caller returns `{action:"handled"}`
 * and never calls `ctx.ui.notify` (the bridge owns the user-facing refusal, D12).
 */
export function isRefusedInput(text: unknown, policy: TeamPolicy | null): boolean {
  if (typeof text !== "string") return false;
  const command = parseSkillCommand(text);
  if (command) return !policy?.skills.some((s) => s.name === command.name);
  const envelope = parseSkillBlock(text);
  if (envelope) {
    const location = canonicalize(envelope.location);
    if (location === null) return true;
    return !policy?.skills.some((s) => {
      const sr = canonicalize(s.root);
      return sr !== null && inside(sr, location);
    });
  }
  return false;
}
