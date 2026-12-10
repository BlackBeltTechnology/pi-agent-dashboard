/** Segmented choice (radiogroup): one recipe for every 2–4 option pick. */
export function Segmented({ value, options, onChange, label, disabled }: {
  value: string;
  options: { value: string; label: string }[];
  onChange?: (v: string) => void;
  label: string;
  disabled?: boolean;
}) {
  return (
    <div role="radiogroup" aria-label={label} className="inline-flex gap-0.5 rounded-md border border-[var(--border-secondary)] bg-[var(--bg-tertiary)] p-0.5">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={value === o.value}
          disabled={disabled}
          onClick={() => onChange?.(o.value)}
          className={`focus-ring min-h-[28px] rounded px-2.5 text-[12px] font-semibold disabled:cursor-not-allowed disabled:opacity-60 ${value === o.value ? "bg-[var(--bg-primary)] text-[var(--text-primary)] shadow-sm" : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"}`}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}
