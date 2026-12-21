/**
 * One-shot role pick for session-model pickers (Kind C).
 *
 * Picking `@coding` resolves the role ONCE (the browser alias registry's
 * answer at pick time — `resolveAlias`, never a later change) and applies the
 * concrete model through the
 * caller's existing `selectModel` / `selectLevel`. The running session does NOT
 * follow later preset changes; the picker shows a transient "via @coding" hint
 * that clears when the session model moves off the resolved value.
 *
 * - unassigned role / no alias provider or its snapshot pending → no change + notice
 * - resolved level the target model does not support → model applied, level
 *   skipped + notice (no nearest-level mapping)
 *
 * See changes: add-role-aware-model-refs (D8), extract-roles-from-core (D3).
 */
import { resolveAlias } from "@blackbelt-technology/dashboard-plugin-runtime/host";
import type { ModelInfo } from "@blackbelt-technology/pi-dashboard-shared/types.js";
import { useCallback, useEffect, useRef, useState } from "react";

export interface RolePickNotice {
  kind: "unassigned" | "level-skipped" | "unavailable";
  role: string;
  level?: string;
}

interface RoleRow {
  role: string;
  assigned: boolean;
  model?: string;
  thinkingLevel?: string;
}

/** The alias's current answer (bare `@role`: its own level), or `unavailable` (no provider / snapshot pending). */
function readRoleRow(role: string): RoleRow | "unavailable" {
  const res = resolveAlias(`@${role}`);
  if (res.state === "no-provider" || res.state === "resolving") return "unavailable";
  if (res.state !== "resolved") return { role, assigned: false };
  return { role, assigned: true, model: res.model, ...(res.level ? { thinkingLevel: res.level } : {}) };
}

export interface UseRolePickOptions {
  /** The model the session (or draft) currently reports, as `provider/id`. */
  currentModel?: string;
  models?: ModelInfo[];
  selectModel: (label: string) => void;
  selectLevel?: (level: string) => void;
}

export interface UseRolePick {
  /** Drop-in `onSelect` for a picker rendered with `allowRoles`. */
  onSelect: (label: string) => void;
  /** `@role` the current session model came from, until it changes. */
  viaRole?: string;
  notice?: RolePickNotice;
  clearNotice: () => void;
}

export function useRolePick(opts: UseRolePickOptions): UseRolePick {
  const { currentModel, models, selectModel, selectLevel } = opts;
  const [via, setVia] = useState<{ role: string; model: string } | null>(null);
  const [notice, setNotice] = useState<RolePickNotice | undefined>();
  // Becomes true once the session has REPORTED the resolved model, so a stale
  // pre-switch `model_update` cannot clear the hint early.
  const confirmed = useRef(false);

  useEffect(() => {
    if (!via) return;
    if (currentModel === via.model) confirmed.current = true;
    else if (confirmed.current) setVia(null);
  }, [currentModel, via]);

  const onSelect = useCallback(
    (label: string) => {
      setNotice(undefined);
      if (!label.startsWith("@")) {
        setVia(null);
        selectModel(label);
        return;
      }
      const role = label.slice(1).split(":")[0] ?? "";
      const row = readRoleRow(role);
      if (row === "unavailable") {
        setNotice({ kind: "unavailable", role: label });
        return;
      }
      if (!row.assigned || !row.model) {
        setNotice({ kind: "unassigned", role: label });
        return;
      }
      selectModel(row.model);
      confirmed.current = false;
      setVia({ role: label, model: row.model });
      const level = row.thinkingLevel;
      if (!level || !selectLevel) return;
      const supported = models?.find((m) => `${m.provider}/${m.id}` === row.model)?.supportedThinkingLevels;
      if (supported?.length && !supported.includes(level)) {
        setNotice({ kind: "level-skipped", role: label, level });
        return;
      }
      selectLevel(level);
    },
    [models, selectLevel, selectModel],
  );

  return { onSelect, viaRole: via?.role, notice, clearNotice: () => setNotice(undefined) };
}

/**
 * Human text for a notice. i18n keys (`rolePickNotice.*`, core-neutral) carry
 * English defaults, matching the surrounding components. See change:
 * decouple-roles-plugin-bridge-wiring.
 */
export function rolePickNoticeText(
  n: RolePickNotice,
  t: (key: string, vars: Record<string, string> | undefined, fallback: string) => string,
): string {
  switch (n.kind) {
    case "unassigned":
      return t("rolePickNotice.unassigned", { role: n.role }, `${n.role} has no model assigned — model unchanged.`);
    case "level-skipped":
      return t(
        "rolePickNotice.levelSkipped",
        { role: n.role, level: n.level ?? "" },
        `Model set from ${n.role}; thinking level ${n.level} is not supported by it, so the level was left unchanged.`,
      );
    default:
      return t("rolePickNotice.unavailable", { role: n.role }, `Could not resolve ${n.role} — model unchanged.`);
  }
}
