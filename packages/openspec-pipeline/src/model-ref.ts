/**
 * Resolve a `review.local.model` value to the string handed to `pi --model`.
 *
 * `pi --model` takes only `provider/id[:thinking]`; a `@role[:level]` alias is resolved here from
 * `~/.pi/agent/providers.json#roles` BEFORE spawning, so an alias never reaches `pi`. Semantics
 * mirror the dashboard's `resolveModelRef` role resolver: ref level >
 * role-assignment level > none. Re-implemented (no workspace import — design D6), `HOME` overridable.
 * An alias that does not resolve is an error — never a fallback to the session default model
 * (that model is the author, so a fallback would be self-review).
 *
 * See change: add-portable-openspec-pipeline (design D6).
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

/** Canonical thinking levels (`THINKING_LEVELS` of the dashboard role schema). */
const LEVELS = ["off", "minimal", "low", "medium", "high", "xhigh", "max"];
/** A value that reaches `pi --model` must not look like an option or carry shell/space characters. */
const SAFE_MODEL_RE = /^[A-Za-z0-9][A-Za-z0-9._:/@+-]*$/;
const ROLE_NAME_RE = /^[A-Za-z0-9][A-Za-z0-9_-]*$/;

export type ModelRefResult = { ok: true; model: string } | { ok: false; error: string };

function splitLevel(value: string): { base: string; level?: string } {
  const idx = value.lastIndexOf(":");
  if (idx <= 0) return { base: value };
  const tail = value.slice(idx + 1);
  return LEVELS.includes(tail) ? { base: value.slice(0, idx), level: tail } : { base: value };
}

/** `~/.pi/agent/providers.json` under `home` (default `$HOME`). */
export function providersFile(home: string = process.env.HOME ?? os.homedir()): string {
  return path.join(home, ".pi", "agent", "providers.json");
}

function readRoles(file: string): { roles: Record<string, unknown> } | { error: string } {
  let raw: string;
  try {
    raw = fs.readFileSync(file, "utf8");
  } catch (e) {
    return { error: `cannot read ${file} (${(e as NodeJS.ErrnoException).code ?? (e as Error).message})` };
  }
  try {
    const roles = (JSON.parse(raw) as { roles?: unknown }).roles;
    if (typeof roles !== "object" || roles === null || Array.isArray(roles)) return { error: `${file} has no \`roles\` object` };
    return { roles: roles as Record<string, unknown> };
  } catch (e) {
    return { error: `${file} is not valid JSON (${(e as Error).message})` };
  }
}

/** The actionable tail of every unresolved-model error. */
const HOW_TO_SET =
  "set `review.local.model` in .pi/openspec-pipeline.json to a literal `provider/model-id`, " +
  "or assign the role in ~/.pi/agent/providers.json (`roles`; the dashboard Roles panel or `update_roles` writes it)";

export function resolveReviewerModel(ref: string | undefined, home?: string): ModelRefResult {
  const value = typeof ref === "string" ? ref.trim() : "";
  if (value === "") return { ok: false, error: `review.local.model is not set — ${HOW_TO_SET}` };
  if (!value.startsWith("@")) return { ok: true, model: value };

  const { base: role, level } = splitLevel(value.slice(1));
  if (!ROLE_NAME_RE.test(role)) return { ok: false, error: `review.local.model ${JSON.stringify(value)} is not a valid role alias — ${HOW_TO_SET}` };

  const file = providersFile(home);
  const read = readRoles(file);
  if ("error" in read) {
    return { ok: false, error: `review.local.model ${JSON.stringify(value)} cannot be resolved: ${read.error} — ${HOW_TO_SET}` };
  }
  const assigned = read.roles[role];
  if (typeof assigned !== "string" || assigned.trim() === "") {
    return { ok: false, error: `review.local.model ${JSON.stringify(value)}: role '${role}' is not configured in ${file} — ${HOW_TO_SET}` };
  }
  const { base, level: assignedLevel } = splitLevel(assigned.trim());
  if (!SAFE_MODEL_RE.test(base) || !base.includes("/")) {
    return { ok: false, error: `review.local.model ${JSON.stringify(value)}: role '${role}' maps to ${JSON.stringify(base)}, which is not a \`provider/id\` — ${HOW_TO_SET}` };
  }
  const finalLevel = level ?? assignedLevel;
  return { ok: true, model: finalLevel ? `${base}:${finalLevel}` : base };
}
