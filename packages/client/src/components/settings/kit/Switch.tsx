/** Switch (`role="switch"`): one recipe for every on/off setting. See change: redesign-settings-ux-and-onboarding. */
export function Switch({ checked, onChange, label, disabled }: { checked: boolean; onChange?: (v: boolean) => void; label: string; disabled?: boolean }) {
  return (
    <button type="button" role="switch" aria-checked={checked} aria-label={label} disabled={disabled} onClick={() => onChange?.(!checked)}
      className={`focus-ring relative h-[22px] w-10 shrink-0 rounded-full border transition-colors disabled:cursor-not-allowed ${checked ? "border-[var(--accent-solid)] bg-[var(--accent-solid)]" : "border-[var(--border-strong)] bg-[var(--bg-tertiary)]"}`}>
      <span className={`absolute left-0.5 top-0.5 h-4 w-4 rounded-full transition-transform ${checked ? "translate-x-[18px] bg-white" : "translate-x-0 bg-[var(--text-secondary)]"}`} />
    </button>
  );
}
