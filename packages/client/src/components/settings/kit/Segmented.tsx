/**
 * Segmented choice (radiogroup): one recipe for every 2–4 option pick.
 * `fill` = equal-width segments across the parent (44 px high on phones), for menus.
 */
export function Segmented({ value, options, onChange, label, disabled, fill = false }: {
  value: string;
  options: { value: string; label: string }[];
  onChange?: (v: string) => void;
  label: string;
  disabled?: boolean;
  fill?: boolean;
}) {
  return (
    <div role="radiogroup" aria-label={label} style={fill ? { gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))` } : undefined} className={`${fill ? "grid" : "inline-flex"} gap-0.5 rounded-md border border-[var(--border-secondary)] bg-[var(--bg-tertiary)] p-0.5`}>
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={value === o.value}
          disabled={disabled}
          title={fill ? o.label : undefined}
          onClick={() => onChange?.(o.value)}
          className={`focus-ring ${fill ? "min-h-[24px] min-w-0 truncate px-1 max-sm:min-h-[44px]" : "min-h-[28px] px-2.5"} rounded text-[12px] font-semibold disabled:cursor-not-allowed disabled:opacity-60 ${value === o.value ? "bg-[var(--bg-primary)] text-[var(--text-primary)] shadow-sm" : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"}`}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}
