/**
 * SkillSearchSettings — settings-section slot component (Settings ▸ Library). Thin wrapper that owns its own
 * Suspense around the lazily imported form, so the form stays out of the cold index chunk (only the i18n
 * catalog is eager).
 *
 * See change: add-context-manager-skill-search (design D9).
 */
import { useT } from "@blackbelt-technology/dashboard-plugin-runtime";
import type React from "react";
import { lazy, Suspense } from "react";

const Form = lazy(() => import("./SkillSearchForm.js").then((m) => ({ default: m.SkillSearchForm })));

export function SkillSearchSettings(): React.ReactElement {
  const t = useT();
  return (
    <Suspense
      fallback={
        <div data-testid="ssk-loading" className="text-sm text-[var(--text-secondary)]">
          {t("loading", undefined, "Loading…")}
        </div>
      }
    >
      <Form />
    </Suspense>
  );
}
