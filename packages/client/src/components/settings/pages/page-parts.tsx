// Extracted from SettingsPanel.tsx. See change: redesign-settings-ux-and-onboarding (task 8.2).

import { FieldShell, SettingsNotice } from "@blackbelt-technology/dashboard-plugin-runtime";
import { DEFAULT_SERVER_HEAP, HEAP_WARN_ABOVE_MB, MIN_HEAP_MB, serverHeapStoreCoupling } from "@blackbelt-technology/pi-dashboard-shared/heap-limits.js";
import { DEFAULT_MEMORY_LIMITS } from "@blackbelt-technology/pi-dashboard-shared/memory-limits.js";
import type React from "react";
import { useEffect, useState } from "react";
import { t as i18nT, useI18n } from "../../../lib/i18n/i18n.js";
import type { Config } from "../settings-config.js";


export function Section({ title, id, children }: { title: string; id?: string; children: React.ReactNode }) {
  return (
    <div id={id}>
      <h2 className="text-sm font-semibold text-[var(--text-primary)] mb-3 pb-1 border-b border-[var(--border-secondary)]">
        {title}
      </h2>
      <div className="space-y-3">
        {children}
      </div>
    </div>
  );
}

/**
 * Indents controls beneath the control that gates them, so the dependency is
 * visible instead of being implied by a `disabled` prop or a conditional
 * render. Presentational only — it changes no gating logic (design D9).
 */
export function GatedGroup({ children }: { children: React.ReactNode }) {
  return (
    <div data-testid="gated-group" className="ml-3 pl-3 border-l border-[var(--border-secondary)] space-y-2">
      {children}
    </div>
  );
}

/**
 * Server-heap × store-budget coupling warning. Rendered beside BOTH fields
 * (server heap ceiling, Max Total Event Bytes): they multiply into the heap
 * the store will occupy, which neither field shows. Non-blocking — the values
 * stay saveable. One shared guard formula, so the warned figure cannot drift
 * from the tested one. See change: guard-server-heap-and-store-coupling (D1).
 */
export function StoreHeapCouplingWarning({ config, testId }: { config: Config; testId: string }) {
  const { t } = useI18n();
  const ceilingMb = config.serverHeap?.maxOldSpaceMb ?? DEFAULT_SERVER_HEAP.maxOldSpaceMb;
  const r = serverHeapStoreCoupling(
    config.memoryLimits?.maxTotalEventBytes ?? DEFAULT_MEMORY_LIMITS.maxTotalEventBytes,
    ceilingMb,
  );
  if (!r.warn) return null;
  const vars = { ceiling: String(ceilingMb), heap: String(r.projectedHeapMb), crash: String(r.crashPointMb) };
  return (
    <SettingsNotice tone="warning" role="status" testId={testId} className="mt-1">
      {r.unbounded
        ? t(
            "settings.heap.storeUnbounded",
            vars,
            `The event store is unbounded (Max Total Event Bytes = 0) under a ${ceilingMb} MB server heap ceiling, so the server will eventually run out of memory. Set a byte budget, or accept this only for a short diagnostic run.`,
          )
        : t(
            "settings.heap.storeCoupling",
            vars,
            `This event budget needs about ${r.projectedHeapMb} MB of heap, above the ~${r.crashPointMb} MB crash point of a ${ceilingMb} MB server heap ceiling. Raise the ceiling or lower Max Total Event Bytes.`,
          )}
    </SettingsNotice>
  );
}

/**
 * A V8 old-space ceiling in MB.
 *
 * Bespoke rather than a `NumberField` because the two bounds behave
 * DIFFERENTLY and that asymmetry is the requirement, not a detail:
 * below `MIN_HEAP_MB` the value is REFUSED (V8's ~192 MB fixed overhead
 * dominates, so the number stops meaning anything), while above
 * `HEAP_WARN_ABOVE_MB` it is WARNED and still saved (an operator with a big
 * host may legitimately want more). A shared NumberField would flatten both
 * into advisory hint text.
 *
 * Refusal here is not the only protection — `loadConfig` falls back to the
 * default for anything that reaches the file by another route.
 * See change: bound-session-heap-and-gc-telemetry (task 10.3 / test-plan #E21).
 */
export function HeapMbField({
  label,
  value,
  onChange,
  onValidityChange,
  hint,
  testId,
}: {
  label: string;
  value: number;
  onChange: (v: number) => void;
  /**
   * Reported UP so Save can be blocked. A refused value never reaches the
   * draft, so without this the panel would happily persist the LAST VALID
   * value while the field shows an error on a different one.
   */
  onValidityChange?: (invalid: boolean) => void;
  hint?: React.ReactNode;
  testId?: string;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const shown = draft ?? String(value);
  // NOT bare `parseInt`: it reads "64abc" as 64, so a typo would be accepted as
  // a ceiling the operator never typed.
  const parsed = /^\d+$/.test(shown.trim()) ? Number.parseInt(shown, 10) : Number.NaN;
  const belowFloor = !Number.isFinite(parsed) || parsed < MIN_HEAP_MB;
  const aboveGuidance = Number.isFinite(parsed) && parsed > HEAP_WARN_ABOVE_MB;
  useEffect(() => {
    onValidityChange?.(belowFloor);
    return () => onValidityChange?.(false);
  }, [belowFloor, onValidityChange]);
  return (
    <div>
      <FieldShell
        label={label}
        unit="MB"
        hint={hint ?? null}
        error={
          belowFloor
            ? i18nT(
                "settings.heap.belowFloor",
                { min: String(MIN_HEAP_MB) },
                `Must be at least ${MIN_HEAP_MB} MB — below that V8's fixed overhead dominates the request.`,
              )
            : null
        }
        testIds={{ error: testId ? `${testId}-error` : undefined }}
        control={({ id, describedBy, invalid }) => (
          <input
            id={id}
            data-testid={testId}
            aria-describedby={describedBy}
            aria-invalid={invalid || undefined}
            type="number"
            className="focus-ring w-24 rounded border border-[var(--border-secondary)] bg-[var(--bg-tertiary)] px-2 py-1 text-right text-sm text-[var(--text-primary)] aria-[invalid=true]:border-[var(--severity-error-border)]"
            value={shown}
            onChange={(e) => {
              setDraft(e.target.value);
              const raw = e.target.value.trim();
              const v = /^\d+$/.test(raw) ? Number.parseInt(raw, 10) : Number.NaN;
              // A refused value is never written to the draft config, so it can
              // neither be saved nor mark the page dirty.
              if (Number.isFinite(v) && v >= MIN_HEAP_MB) onChange(v);
            }}
            onBlur={() => setDraft(null)}
          />
        )}
      />
      {aboveGuidance && (
        <SettingsNotice tone="warning" role="status" testId={testId ? `${testId}-warn` : undefined} className="mt-1">
          {i18nT(
            "settings.heap.aboveGuidance",
            { max: String(HEAP_WARN_ABOVE_MB) },
            `Above ${HEAP_WARN_ABOVE_MB} MB is unusually large. The value is still saved.`,
          )}
        </SettingsNotice>
      )}
    </div>
  );
}
