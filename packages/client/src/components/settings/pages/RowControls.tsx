/**
 * Small kit-row controls the Extend / System pages share: a number row (unit inside the box,
 * digits only), a switch row and a select row. Built on the kit `Row`; tokens only.
 * See change: redesign-settings-ux-and-onboarding (tasks 11, 14).
 */
import type { ReactNode } from "react";
import { CONTROL, Row } from "../kit/index.js";

type Tone = "warning" | "success" | "muted" | "error" | "info";

export function RowSwitch({ label, checked, onChange, disabled, testId, ...rest }: {
  label: string; checked: boolean; onChange: (v: boolean) => void; disabled?: boolean; testId: string;
  help?: ReactNode; keyName?: string; def?: ReactNode; note?: ReactNode; noteTone?: Tone; indent?: boolean; status?: ReactNode;
}) {
  return (
    <Row label={label} testId={testId} disabled={disabled} {...rest}>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label={label}
        disabled={disabled}
        data-testid={`${testId}-switch`}
        onClick={() => onChange(!checked)}
        className={`focus-ring relative h-5 w-9 shrink-0 rounded-full border border-[var(--border-secondary)] transition-colors ${checked ? "bg-[var(--accent-solid)]" : "bg-[var(--bg-tertiary)]"}`}
      >
        <span className={`absolute top-0.5 size-3.5 rounded-full bg-white transition-all ${checked ? "left-[18px]" : "left-0.5"}`} />
      </button>
    </Row>
  );
}

export function RowNumber({ label, unit, value, onChange, disabled, testId, ...rest }: {
  label: string; unit?: string; value: number; onChange: (v: number) => void; disabled?: boolean; testId: string;
  help?: ReactNode; keyName?: string; def?: ReactNode; note?: ReactNode; noteTone?: Tone; indent?: boolean; status?: ReactNode;
}) {
  return (
    <Row label={label} testId={testId} disabled={disabled} {...rest}>
      <span className="inline-flex items-center gap-1.5">
        <input
          type="number"
          aria-label={label}
          data-testid={`${testId}-input`}
          disabled={disabled}
          className={`${CONTROL} w-28 text-right`}
          value={Number.isFinite(value) ? value : ""}
          onChange={(e) => onChange(Number(e.target.value.replace(/\D/g, "")) || 0)}
        />
        {unit && <span className="text-[12px] text-[var(--text-secondary)]">{unit}</span>}
      </span>
    </Row>
  );
}

export function RowSelect({ label, value, options, onChange, disabled, testId, width = "w-64", ...rest }: {
  label: string; value: string; options: { value: string; label: string }[]; onChange: (v: string) => void;
  disabled?: boolean; testId: string; width?: string;
  help?: ReactNode; keyName?: string; def?: ReactNode; note?: ReactNode; noteTone?: Tone; indent?: boolean; status?: ReactNode;
}) {
  return (
    <Row label={label} testId={testId} disabled={disabled} {...rest}>
      <select aria-label={label} data-testid={`${testId}-select`} disabled={disabled} className={`${CONTROL} ${width}`} value={value} onChange={(e) => onChange(e.target.value)}>
        {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
      </select>
    </Row>
  );
}
