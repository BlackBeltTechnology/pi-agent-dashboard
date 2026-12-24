/**
 * Teammate guard layers (tasks 9.1–9.6; design D11). Copy-adapted from
 * `packages/team-plugin/src/extension/guard.ts` (cross-plugin imports are not
 * allowed for bundled plugins; extraction is a recorded follow-up). The policy is
 * the spawn-time projection in `PI_EXT_AGENT_TEAMS_POLICY`:
 *
 *  - tool name gate (backstop for `scope.tools`; team tools always allowed)
 *  - skill layer 2 `before_agent_start`: in-place `systemPromptOptions.skills` filter
 *  - skill layer 3 `input`: refuse ungranted `/skill:<name>` and out-of-root envelopes
 *  - skill layer 4 `tool_call`: `read` of a `SKILL.md` outside the granted roots, judged by the real
 *    file under both pi path readings (change: update-pi-core-1-11-adopt-apis, D8)
 *  - sleep-poll guard and git-write guard on `bash` (advisory: see `shell-guard.ts`)
 *
 * Layer 1 (spawn scope `noSkills` + resolved `skills`) is server side. With `bash`
 * allowed the skill allowlist is advisory: a shell can `cat` anything.
 * See change: add-agent-teams-core.
 */
import path from "node:path";
import { parseSkillBlock, parseSkillCommand } from "@blackbelt-technology/pi-dashboard-shared/skill-block-parser.js";
import { canonicalizeTarget, isPathWithinRoots, resolveToolTargets } from "@blackbelt-technology/pi-dashboard-shared/tool-path-resolve.js";
import { policyHash as hashPolicyString, type TeammatePolicy } from "../shared/policy.js";
import { TEAM_TOOLS_BY_ROLE } from "../shared/protocol.js";
import { openspecWriteBlock } from "./openspec-guard.js";
import { commandWritesGit, GIT_WRITE_REASON, isSleepPoll, SLEEP_REASON } from "./shell-guard.js";

export type Decision = { allow: true } | { allow: false; reason: string };

/** What the handlers consult; `enabled:false` (the session left its team) makes every handler inert. */
export interface GuardState {
  enabled: boolean;
  /** `null` ⇒ the env policy is missing or unparseable: fail closed (block every tool call). */
  policy: TeammatePolicy | null;
  /**
   * Member of an `openspec-apply` team (spawn env `PI_EXT_AGENT_TEAMS_OPENSPEC_PROFILE=apply`): `write`/`edit` of
   * `<cwd>/openspec/changes/*\/tasks.md` and `…/specs/**` are refused. `cwd` is the shared (lead) cwd.
   * See change: add-agent-teams-openspec.
   */
  openspecApply?: { cwd: string };
}

/** Optional extra layers of `decideToolCall` (absent ⇒ the core guard only). */
export interface DecideExtras {
  openspecApply?: { cwd: string };
  /** The calling session's working directory (relative paths resolve there). Default: the process cwd. */
  cwd?: string;
}

const TEAM_TOOL_NAMES: ReadonlySet<string> = new Set(TEAM_TOOLS_BY_ROLE.member);

/** Hash of the exact env policy string — what the server expects in `hello`. */
export function hashOfEnvPolicy(raw: string | undefined): string | undefined {
  return typeof raw === "string" && raw !== "" ? hashPolicyString(raw) : undefined;
}

function canonicalize(p: string): string | null {
  try {
    return canonicalizeTarget(path.resolve(p));
  } catch {
    return null;
  }
}

/** `~`, URLs and NULs, as written or behind the `@` an older pi strips: a skill file named that way is refused, granted or not. */
const isUnconfinable = (raw: string): boolean => raw.includes("\0") || /^@?(?:~|[a-zA-Z][a-zA-Z0-9+.-]+:)/.test(raw);

function insideRoot(root: string, target: string): boolean {
  const r = canonicalize(root);
  return r !== null && isPathWithinRoots(target, [r]);
}

const isSkillFile = (p: string): boolean => path.basename(p).toLowerCase() === "skill.md";

/** Is `raw` a `SKILL.md` (by name or by the real file behind it, under either pi reading) outside the granted roots? */
function isUngrantedSkillPath(raw: string, cwd: string, skills: NonNullable<TeammatePolicy["skills"]>): boolean {
  let targets: string[];
  try {
    targets = resolveToolTargets(raw, cwd, "read");
  } catch {
    return true; // cannot be placed: pi cannot open it either
  }
  const unconfinable = isUnconfinable(raw);
  if (unconfinable && isSkillFile(raw)) return true;
  return targets.some((abs) => {
    const target = canonicalize(abs);
    if (target === null) return true;
    if (!isSkillFile(abs) && !isSkillFile(target)) return false;
    return unconfinable || !skills.some((s) => insideRoot(s.root, target));
  });
}

/** Layer 4: may the model `read` this path? Only `SKILL.md` files are restricted, and only when a skill allowlist exists. */
function readsUngrantedSkill(input: unknown, policy: TeammatePolicy, cwd: string): boolean {
  const { skills } = policy;
  if (!skills) return false;
  const args = input && typeof input === "object" ? (input as Record<string, unknown>) : {};
  return ["path", "file_path"].some((key) => {
    const v = args[key];
    return typeof v === "string" && isUngrantedSkillPath(v, cwd, skills);
  });
}

/** The sleep-poll and git-write guards of one `bash` command; `undefined` = allowed. */
function bashDecision(command: string, policy: TeammatePolicy): Decision | undefined {
  if (policy.blockSleepPolling && isSleepPoll(command)) return { allow: false, reason: SLEEP_REASON };
  if (policy.blockGitWrite && policy.committer === "lead" && commandWritesGit(command)) return { allow: false, reason: GIT_WRITE_REASON };
  return undefined;
}

/** Layers that only apply to some members (today: the apply-team sole-writer guard). */
function extraDecision(toolName: string, input: unknown, extras: DecideExtras): Decision {
  const reason = extras.openspecApply ? openspecWriteBlock(toolName, input, extras.openspecApply.cwd, { sessionCwd: extras.cwd }) : undefined;
  return reason ? { allow: false, reason } : { allow: true };
}

export function decideToolCall(toolName: unknown, input: unknown, policy: TeammatePolicy | null, extras: DecideExtras = {}): Decision {
  if (!policy) return { allow: false, reason: "policy_unavailable" };
  if (typeof toolName !== "string") return { allow: false, reason: "tool_not_allowed" };
  if (policy.tools && !policy.tools.includes(toolName) && !TEAM_TOOL_NAMES.has(toolName)) {
    return { allow: false, reason: `tool_not_allowed: ${toolName}` };
  }
  const args = input && typeof input === "object" ? (input as Record<string, unknown>) : {};
  const shell = toolName === "bash" && typeof args.command === "string" ? bashDecision(args.command, policy) : undefined;
  if (shell) return shell;
  if (toolName === "read" && readsUngrantedSkill(input, policy, extras.cwd ?? process.cwd())) return { allow: false, reason: "skill_not_granted: read of a SKILL.md outside the granted skill roots" };
  return extraDecision(toolName, input, extras);
}

/**
 * Layer 2 predicate for `before_agent_start`: keep a listed skill only when its `(name, canonical filePath)`
 * matches a grant (`<root>/SKILL.md`), at most one entry per grant. Construct a FRESH predicate per agent
 * start — the grant slots are single-use (team-plugin audit F3).
 */
function grantedSkillFilter(policy: TeammatePolicy | null): (entry: unknown) => boolean {
  if (!policy?.skills) return policy ? () => true : () => false;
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

/** Layer 3: is this user input refused? An ungranted `/skill:<name>` or an envelope located outside every granted root. */
function isRefusedInput(text: unknown, policy: TeammatePolicy | null): boolean {
  if (typeof text !== "string") return false;
  if (policy && !policy.skills) return false; // unrestricted
  const command = parseSkillCommand(text);
  if (command) return !policy?.skills?.some((s) => s.name === command.name);
  const envelope = parseSkillBlock(text);
  if (envelope) {
    const location = canonicalize(envelope.location);
    if (location === null) return true;
    return !policy?.skills?.some((s) => insideRoot(s.root, location));
  }
  return false;
}

// ── pi event handlers ────────────────────────────────────────────────────────

export function createToolCallHandler(state: GuardState) {
  return (event: { toolName?: unknown; input?: unknown } | undefined, ctx?: { cwd?: string }): { block: true; reason: string } | undefined => {
    if (!state.enabled) return undefined;
    const d = decideToolCall(event?.toolName, event?.input, state.policy, { openspecApply: state.openspecApply, cwd: ctx?.cwd });
    return d.allow ? undefined : { block: true, reason: `agent-teams: ${d.reason}` };
  };
}

/** Splice `systemPromptOptions.skills` in place; never return a `systemPrompt` string. */
export function createBeforeAgentStartHandler(state: GuardState) {
  return (event: { systemPromptOptions?: { skills?: unknown } } | undefined): undefined => {
    if (!state.enabled) return undefined;
    const skills = event?.systemPromptOptions?.skills;
    if (!Array.isArray(skills)) return undefined;
    skills.splice(0, skills.length, ...skills.filter(grantedSkillFilter(state.policy)));
    return undefined;
  };
}

/** `{action:"handled"}` drops the text before any skill expansion. */
export function createInputHandler(state: GuardState) {
  return (event: { text?: unknown } | undefined): { action: "handled" } | { action: "continue" } => {
    if (!state.enabled) return { action: "continue" };
    return isRefusedInput(event?.text, state.policy) ? { action: "handled" } : { action: "continue" };
  };
}
