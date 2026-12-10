/**
 * Pinned chips + "Add a skill" combobox: WAI-ARIA APG combobox + listbox over removable chips. Names are
 * validated on Enter / blur, never per keystroke; a typed name not in the global list is pinned as a free name
 * (a project skill). At most 50 chips.
 *
 * See change: add-context-manager-skill-search (task 10.2; accepted mock 2026-12-10-skill-search-settings).
 */
import { useT } from "@blackbelt-technology/dashboard-plugin-runtime";
import { mdiClose, mdiPin } from "@mdi/js";
import { Icon } from "@mdi/react";
import { type ReactNode, useId, useMemo, useState } from "react";
import { MAX_PINNED, skillNameProblem } from "../shared/skills-settings.js";
import type { SkillSearchConfig } from "./skills-api.js";

const CHIP = "inline-flex min-h-[28px] items-center gap-1 rounded-full border border-[var(--border-secondary)] bg-[var(--bg-tertiary)] pl-2.5 pr-1 text-[12px] font-mono text-[var(--text-primary)]";
const CHIP_X = "focus-ring inline-flex size-6 items-center justify-center rounded-full text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] disabled:opacity-40";
const INPUT = "focus-ring w-full rounded border border-[var(--border-secondary)] bg-[var(--bg-tertiary)] px-2 py-1 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-secondary)] disabled:cursor-not-allowed aria-[invalid=true]:border-[var(--severity-error-border)]";

interface Opt {
  key: string;
  name: string;
  label: ReactNode;
  meta: string;
  disabled?: string;
  free?: boolean;
}

export function PinnedPicker({
  value,
  offered,
  disabled,
  scanFailed,
  describedBy,
  id,
  onChange,
}: {
  value: string[];
  offered: SkillSearchConfig["picker"];
  disabled: boolean;
  scanFailed: boolean;
  describedBy: string | undefined;
  id: string;
  onChange: (next: string[]) => void;
}) {
  const t = useT();
  const listId = useId();
  const [q, setQ] = useState("");
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const [tried, setTried] = useState(false);
  const query = q.trim();
  const problem = query ? skillNameProblem(query) : undefined;
  const err = tried && problem ? t(`nameError_${problem}`, undefined, FALLBACK_ERRORS[problem] ?? "Not a valid skill name.") : null;
  const matches = useMemo(() => offered.filter((s) => !value.includes(s.name) && (query === "" || s.name.includes(query.toLowerCase()) || s.description.toLowerCase().includes(query.toLowerCase()))).slice(0, 8), [offered, value, query]);
  const exact = offered.some((s) => s.name === query) || value.includes(query);
  const reasonText = (code: string): string => t(`nameError_${code}`, undefined, FALLBACK_ERRORS[code] ?? code);
  const options: Opt[] = [
    ...matches.map((s) => ({ key: s.name, name: s.name, label: s.name, meta: `${t("sourceGlobal", undefined, "global")} · ${s.description}`, disabled: s.invalid })),
    ...(query && !exact && !problem ? [{ key: `free:${query}`, name: query, label: <>{t("pinFree", { name: query }, `Pin “${query}”`)}</>, meta: t("pinFreeMeta", undefined, "Not in the global list: a project skill is pinned by name"), free: true }] : []),
  ];
  const add = (name: string) => {
    if (value.length >= MAX_PINNED || skillNameProblem(name)) return;
    onChange([...value, name]);
    setQ("");
    setActive(0);
  };
  const pick = (o: Opt | undefined) => {
    if (o && !o.disabled) add(o.name);
  };
  const full = value.length >= MAX_PINNED;
  return (
    <div className="flex w-full flex-col gap-2">
      <ul className="flex flex-wrap gap-1.5" aria-label={t("pinnedList", undefined, "Pinned skills")} data-testid="ssk-pinned-list">
        {value.length === 0 && <li className="text-[12px] text-[var(--text-secondary)]">{t("noPinned", undefined, "None pinned: only skill_search finds skills.")}</li>}
        {value.map((n) => (
          <li key={n} className={CHIP} data-testid={`ssk-chip-${n}`}>
            <Icon path={mdiPin} size={0.5} className="text-[var(--text-secondary)]" aria-hidden />
            {n}
            <button type="button" className={CHIP_X} aria-label={t("unpin", { name: n }, `Unpin ${n}`)} disabled={disabled} data-testid={`ssk-unpin-${n}`} onClick={() => onChange(value.filter((x) => x !== n))}>
              <Icon path={mdiClose} size={0.55} aria-hidden />
            </button>
          </li>
        ))}
      </ul>
      <div className="relative">
        <input
          id={id}
          data-testid="ssk-pin-input"
          role="combobox"
          aria-expanded={open && options.length > 0}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={open && options[active] ? `${listId}-${active}` : undefined}
          aria-describedby={[describedBy, err ? `${id}-err` : null].filter(Boolean).join(" ") || undefined}
          aria-invalid={err ? true : undefined}
          className={INPUT}
          placeholder={full ? t("fullPlaceholder", { max: MAX_PINNED }, `${MAX_PINNED} skills pinned (the limit)`) : t("addPlaceholder", undefined, "Add a skill: type a name or a word from its description")}
          value={q}
          disabled={disabled || full}
          autoComplete="off"
          onFocus={() => setOpen(true)}
          onBlur={() => {
            setTimeout(() => setOpen(false), 120);
            if (query) setTried(true);
          }}
          onChange={(e) => {
            setQ(e.target.value);
            setTried(false);
            setOpen(true);
            setActive(0);
          }}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown") {
              e.preventDefault();
              setOpen(true);
              setActive((a) => Math.min(a + 1, options.length - 1));
            } else if (e.key === "ArrowUp") {
              e.preventDefault();
              setActive((a) => Math.max(a - 1, 0));
            } else if (e.key === "Enter") {
              e.preventDefault();
              if (options[active] && !options[active].disabled) pick(options[active]);
              else if (query) setTried(true);
            } else if (e.key === "Escape") setOpen(false);
          }}
        />
        {err && (
          <p id={`${id}-err`} role="alert" data-testid="ssk-pin-error" className="mt-1 text-xs text-[var(--severity-error-fg)]">
            {t("nameNotSkill", { name: query, reason: err }, `“${query}” is not a skill name. ${err}`)}
          </p>
        )}
        {open && options.length > 0 && (
          <ul id={listId} role="listbox" aria-label={t("skillsToPin", undefined, "Skills to pin")} data-testid="ssk-pin-listbox" className="absolute left-0 right-0 z-10 mt-1 max-h-[260px] overflow-y-auto rounded-lg border border-[var(--border-secondary)] bg-[var(--bg-secondary)] py-1 shadow-lg">
            {options.map((o, i) => (
              <li
                key={o.key}
                id={`${listId}-${i}`}
                role="option"
                aria-selected={i === active}
                aria-disabled={o.disabled ? true : undefined}
                data-testid={o.free ? "ssk-opt-free" : `ssk-opt-${o.name}`}
                onMouseDown={(e) => {
                  e.preventDefault();
                  pick(o);
                }}
                onMouseEnter={() => setActive(i)}
                className={`flex min-h-[36px] cursor-pointer flex-col justify-center px-3 py-1 ${i === active ? "bg-[var(--bg-hover)]" : ""} ${o.disabled ? "cursor-not-allowed opacity-60" : ""}`}
              >
                <span className={`text-[13px] ${o.free ? "font-semibold" : "font-mono"} text-[var(--text-primary)]`}>{o.label}</span>
                <span className="truncate text-[11px] text-[var(--text-secondary)]" title={o.meta}>
                  {o.disabled ? t("cannotPin", { reason: reasonText(o.disabled) }, `Cannot be pinned: ${reasonText(o.disabled)}`) : o.meta}
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>
      {scanFailed && (
        <p data-testid="ssk-scan-failed" className="text-xs text-[var(--text-secondary)]">
          {t("scanFailed", undefined, "The skill list could not be read. Type a skill name to pin it.")}
        </p>
      )}
    </div>
  );
}

const FALLBACK_ERRORS: Record<string, string> = {
  empty: "Enter a skill name.",
  too_long: "At most 64 characters.",
  invalid_characters: "Use lowercase letters, digits and hyphens.",
  edge_hyphen: "No hyphen at the start or the end.",
  double_hyphen: "No two hyphens in a row.",
};
