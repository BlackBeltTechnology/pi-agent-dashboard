/**
 * Mailbox between the home-frame bridge (`applyRolePreset`) and the Model roles
 * editor (`roles-plugin` `BuiltInRolesSettings`). The bridge publishes a role → ref
 * map; the editor stages it as UNSAVED `pending` picks (the user still presses Save).
 *
 * Why a mailbox + event: the editor may not be mounted yet when the bridge navigates to
 * Settings ▸ Default model & roles, so the payload parks on `globalThis` until the editor
 * takes it; if it is already mounted it takes it on the event. `globalThis` (not a module
 * variable) because the roles plugin is a separately bundled module.
 *
 * See change: add-welcome-tutorial (D10: "applyRolePreset prefills Model roles for user confirmation").
 */

export const ROLES_PREFILL_EVENT = "pi:roles-prefill";

const SLOT = "__piRolesPrefill" as const;

type Slotted = { [SLOT]?: Record<string, string> };

/** Park `roles` and notify a mounted editor. Replaces a previously parked, untaken preset. */
export function publishRolesPrefill(roles: Record<string, string>): void {
  (globalThis as Slotted)[SLOT] = { ...roles };
  if (typeof window !== "undefined" && typeof window.dispatchEvent === "function") {
    window.dispatchEvent(new CustomEvent(ROLES_PREFILL_EVENT));
  }
}

/** Take (and clear) the parked preset; `null` when none is waiting. */
export function takeRolesPrefill(): Record<string, string> | null {
  const g = globalThis as Slotted;
  const roles = g[SLOT] ?? null;
  delete g[SLOT];
  return roles;
}
