/** Plain words for stored states and results, and the status pill built from them. */
import { SettingsStatusPill, type SettingsStatusTone } from "@blackbelt-technology/dashboard-plugin-runtime";
import { mdiEyeOffOutline } from "@mdi/js";
import type React from "react";
import type { OutcomeResult, ProblemState, SimAttempt, SimProblemSummary } from "../shared/types.js";
import type { useSimT } from "./page-i18n.js";

export type T = ReturnType<typeof useSimT>;

export const RESULTS: readonly OutcomeResult[] = ["fixed", "reduced", "missed", "inconclusive"];

const RESULT_TONE: Record<OutcomeResult, SettingsStatusTone> = { fixed: "success", reduced: "info", missed: "error", inconclusive: "neutral" };

export function resultLabel(t: T, r: OutcomeResult): string {
  switch (r) {
    case "fixed":
      return t("resultFixed", undefined, "Worked");
    case "reduced":
      return t("resultReduced", undefined, "Helped a bit");
    case "missed":
      return t("resultMissed", undefined, "Didn't work");
    case "inconclusive":
      return t("resultInconclusive", undefined, "Can't tell");
  }
}

/** Record names are often slugs: show `stale-worktree-modules` as "Stale worktree modules". Display only. */
function humanName(name: string): string {
  const s = /\s/.test(name) ? name : name.replace(/[-_]+/g, " ").trim() || name;
  return s.charAt(0).toUpperCase() + s.slice(1);
}

export const problemTitle = (t: T, p: Pick<SimProblemSummary, "name">): string =>
  p.name === undefined ? t("hiddenNote", undefined, "Hidden note") : humanName(p.name);

export const day = (iso: string): string => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
};

export interface Status {
  state: ProblemState;
  checked: number;
  total: number;
  result?: OutcomeResult;
}

/** The status of one attempt, in the same terms the server uses for a problem. */
export function attemptStatus(a: SimAttempt): Status {
  const results = a.predictions.map((p) => p.result);
  const checked = results.filter((r) => r !== "pending").length;
  const result = (["missed", "inconclusive", "reduced", "fixed"] as const).find((r) => results.includes(r));
  const withheld = { screen: "hidden", unreviewed: "undecided", declined: "declined" } as const;
  let state: ProblemState;
  if (a.status === "reverted") state = "undone";
  else if (a.withheldKind) state = withheld[a.withheldKind];
  else if (result === "missed") state = "missed";
  else state = checked < results.length ? "pending" : "checked";
  return { state, checked, total: results.length, ...(result ? { result } : {}) };
}

export function ResultPill({ t, result }: { t: T; result: OutcomeResult }): React.ReactElement {
  return (
    <SettingsStatusPill tone={RESULT_TONE[result]} status={result} testId="sim-result">
      {resultLabel(t, result)}
    </SettingsStatusPill>
  );
}

export function StatusPill({ t, s }: { t: T; s: Status }): React.ReactElement {
  const pill = (tone: SettingsStatusTone, text: string, icon?: string) => (
    <SettingsStatusPill tone={tone} status={s.state} testId="sim-status" {...(icon ? { icon } : {})}>
      {text}
    </SettingsStatusPill>
  );
  if (s.state === "undecided") return pill("warning", t("stateUndecided", undefined, "Needs approval"));
  if (s.state === "declined") return pill("neutral", t("stateDeclined", undefined, "Kept from agents"), mdiEyeOffOutline);
  if (s.state === "hidden") return pill("neutral", t("stateHidden", undefined, "Hidden"), mdiEyeOffOutline);
  if (s.state === "undone") return pill("neutral", t("stateUndone", undefined, "Undone"));
  if (s.state === "missed") return pill("error", resultLabel(t, "missed"));
  if (s.state === "pending")
    return pill(
      "neutral",
      s.checked
        ? t("checkedOf", { n: s.checked, total: s.total }, `${s.checked} of ${s.total} checked`)
        : t("notChecked", undefined, "Not checked yet"),
    );
  return pill(RESULT_TONE[s.result ?? "fixed"], resultLabel(t, s.result ?? "fixed"));
}
