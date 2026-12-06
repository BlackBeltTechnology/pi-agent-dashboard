/**
 * roles-plugin · bridge entry (runs inside every pi session as a pi extension).
 *
 * Answers the generic delegation-guidance probe (`DELEGATION_GUIDANCE_CHANNEL`)
 * with ONE bullet telling the model to call `list_roles` to discover the
 * available roles and to prefer `model: "@<role>"` over literal model ids.
 * Lists no roles itself (no cap, no stale list); added only when the resolver's
 * `roles:get-all` probe reports at least one assigned role. See change:
 * roles-discovery-via-list-roles.
 *
 * Names no tool: the bridge that owns the delegation tool (subagents) emits the
 * probe and attaches the bullets. With the roles plugin off there is no
 * guidance; with no delegation bridge nothing attaches it. See change:
 * add-plugin-bridge-contributions (D12/D13), externalize-flows-and-subagents (C7).
 */
import {
  DELEGATION_GUIDANCE_CHANNEL,
  type DelegationGuidanceProbe,
} from "@blackbelt-technology/pi-dashboard-shared/dashboard-plugin/bridge-seams.js";

export const ROLES_GET_ALL_CHANNEL = "roles:get-all";
/** `provider/model` with an optional `:level` suffix; no whitespace. */
const MODEL_REF_RE = /^[^\s/]+\/\S+$/;
/** Build the guideline bullet from a raw role map; undefined when nothing assignable. */
export function buildRoleGuideline(roles: unknown): string | undefined {
  if (!roles || typeof roles !== "object") return undefined;
  const hasAssigned = Object.values(roles as Record<string, unknown>).some(
    (v) => typeof v === "string" && MODEL_REF_RE.test(v.trim()),
  );
  if (!hasAssigned) return undefined;
  return (
    `When delegating to a subagent, prefer a role ref \`model: "@<role>"\` over a literal model id ` +
    `so the user's role assignments decide the model. Call \`list_roles\` to discover the ` +
    `available roles (only roles whose model is usable are listed).`
  );
}

interface PiLike {
  events?: {
    emit: (channel: string, data: unknown) => void;
    on?: (channel: string, handler: (data: unknown) => void) => unknown;
  };
}

export default function activate(ctx: unknown): void {
  const c = ctx as { pi?: PiLike } | PiLike | undefined;
  const pi = ((c as { pi?: PiLike } | undefined)?.pi ?? c) as PiLike | undefined;
  const events = pi?.events;
  if (!events || typeof events.on !== "function") return;
  try {
    events.on(DELEGATION_GUIDANCE_CHANNEL, (data: unknown) => {
      try {
        const probe: { roles?: unknown } = {};
        events.emit(ROLES_GET_ALL_CHANNEL, probe);
        const guideline = buildRoleGuideline(probe.roles);
        const out = data as DelegationGuidanceProbe | undefined;
        if (!guideline || !out || !Array.isArray(out.guidelines)) return;
        out.guidelines.push(guideline);
      } catch {
        /* guidance is best-effort; never block a run */
      }
    });
  } catch {
    /* a stale runtime's `on` throws — nothing to wire */
  }
}
