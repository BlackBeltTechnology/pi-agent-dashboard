import { CONTROL } from "./styles.js";

/** Number box with the unit INSIDE (no separate unit chip). Text-valued so a page can validate while typing. */
export function NumberInput({ value, unit, onChange, label, invalid, testId, placeholder, disabled }: { value: number | string; unit?: string; onChange?: (v: string) => void; label: string; invalid?: boolean; testId?: string; placeholder?: string; disabled?: boolean }) {
  return (
    <span className={`${CONTROL} inline-flex w-32 items-center gap-1 px-0`}>
      <input data-testid={testId} placeholder={placeholder} disabled={disabled} aria-label={label} aria-invalid={invalid || undefined} inputMode="numeric" value={value} onChange={(e) => onChange?.(e.target.value)}
        className="min-w-0 flex-1 bg-transparent px-2 text-right outline-none" />
      {unit && <span className="pr-2 text-[12px] text-[var(--text-secondary)]">{unit}</span>}
    </span>
  );
}
