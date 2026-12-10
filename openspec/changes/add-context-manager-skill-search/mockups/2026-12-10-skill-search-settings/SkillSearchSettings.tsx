// PROPOSED skill-search-settings plugin section (mock code; the plugin does not exist yet).
// Built only from the runtime settings kit (`@rt/settings-fields.tsx`: ToggleField, FieldShell,
// SettingsNotice) and theme tokens; registers with the host Save bar via `useSettingsDraftSource`
// exactly as ContextModeSettingsForm does. Pinned picker = WAI-ARIA APG combobox + listbox
// (https://www.w3.org/WAI/ARIA/apg/patterns/combobox/) over removable chips (ui-contract "chip / pill").
// See change: add-context-manager-skill-search (specs/skill-search-settings, design D9).
import { FieldShell, SettingsNotice, ToggleField } from "@rt/settings-fields.tsx";
import { useSettingsDraftSource } from "@rt/settings-draft-context.tsx";
import { mdiClose, mdiPin } from "@mdi/js";
import { Icon } from "@mdi/react";
import { type ReactNode, useCallback, useEffect, useId, useMemo, useState } from "react";

export const CONFIG_URL = "/api/plugins/skill-search-settings/config";

/** What GET /config returns (design D9). */
export interface SkillSearchConfig {
  filePath: string;
  /** Keys present in the global file's `skills` object (absent = default). */
  skills: { enabled?: boolean; pinned?: string[]; hint?: boolean };
  defaults: { enabled: boolean; pinned: string[]; hint: boolean };
  /** Global-scope skills the picker offers; `invalid` = fails pi's name rules (listed disabled). */
  picker: { name: string; description: string; source: string; invalid?: string }[];
  corrupt: boolean;
  contextManagerInstalled: boolean | null;
  /** Value of PI_CONTEXT_MANAGER_SKILLS in the server's env, or null. */
  envOverride: string | null;
  scanFailed: boolean;
}

/** pi `validateName`: lowercase letters, digits, single hyphens, no edge hyphen, <= 64. */
export function nameError(n: string): string | null {
  if (!n) return null;
  if (n.length > 64) return "At most 64 characters.";
  if (!/^[a-z0-9-]+$/.test(n)) return "Use lowercase letters, digits and hyphens.";
  if (n.startsWith("-") || n.endsWith("-") || n.includes("--")) return "No hyphen at the start, at the end or twice in a row.";
  return null;
}

type Draft = { enabled?: boolean; pinned?: string[]; hint?: boolean };

const CHIP =
  "inline-flex min-h-[28px] items-center gap-1 rounded-full border border-[var(--border-secondary)] bg-[var(--bg-tertiary)] pl-2.5 pr-1 text-[12px] font-mono text-[var(--text-primary)]";
const CHIP_X =
  "focus-ring inline-flex size-6 items-center justify-center rounded-full text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] disabled:opacity-40";
const INPUT =
  "focus-ring w-full rounded border border-[var(--border-secondary)] bg-[var(--bg-tertiary)] px-2 py-1 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-secondary)] disabled:cursor-not-allowed aria-[invalid=true]:border-[var(--severity-error-border)]";

/** Pinned chips + "Add a skill" combobox. */
function PinnedPicker({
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
  const listId = useId();
  const [q, setQ] = useState("");
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  // Validation shows on Enter / blur, never per keystroke (NN/g inline validation).
  const [tried, setTried] = useState(false);
  const query = q.trim();
  const bad = nameError(query);
  const err = tried ? bad : null;
  const matches = useMemo(
    () => offered.filter((s) => !value.includes(s.name) && (query === "" || s.name.includes(query.toLowerCase()) || s.description.toLowerCase().includes(query.toLowerCase()))).slice(0, 8),
    [offered, value, query],
  );
  const exact = offered.some((s) => s.name === query) || value.includes(query);
  type Opt = { key: string; name: string; label: ReactNode; meta: string; disabled?: string; free?: boolean };
  const options: Opt[] = [
    ...matches.map((s) => ({ key: s.name, name: s.name, label: s.name, meta: `${s.source} · ${s.description}`, disabled: s.invalid })),
    ...(query && !exact && !bad ? [{ key: `free:${query}`, name: query, label: <>Pin “{query}”</>, meta: "Not in the global list: a project skill is pinned by name", free: true }] : []),
  ];
  const add = (name: string) => {
    if (value.length >= 50 || nameError(name)) return;
    onChange([...value, name]);
    setQ("");
    setActive(0);
  };
  const pick = (o: Opt | undefined) => {
    if (o && !o.disabled) add(o.name);
  };
  const full = value.length >= 50;
  return (
    <div className="flex w-full flex-col gap-2">
      <ul className="flex flex-wrap gap-1.5" aria-label="Pinned skills" data-testid="ssk-pinned-list">
        {value.length === 0 && <li className="text-[12px] text-[var(--text-secondary)]">None pinned: only skill_search finds skills.</li>}
        {value.map((n) => (
          <li key={n} className={CHIP} data-testid={`ssk-chip-${n}`}>
            <Icon path={mdiPin} size={0.5} className="text-[var(--text-secondary)]" aria-hidden />
            {n}
            <button type="button" className={CHIP_X} aria-label={`Unpin ${n}`} disabled={disabled} data-testid={`ssk-unpin-${n}`} onClick={() => onChange(value.filter((x) => x !== n))}>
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
          placeholder={full ? "50 skills pinned (the limit)" : "Add a skill: type a name or a word from its description"}
          value={q}
          disabled={disabled || full}
          autoComplete="off"
          onFocus={() => setOpen(true)}
          onBlur={() => { setTimeout(() => setOpen(false), 120); if (query) setTried(true); }}
          onChange={(e) => {
            setQ(e.target.value);
            setTried(false);
            setOpen(true);
            setActive(0);
          }}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown") { e.preventDefault(); setOpen(true); setActive((a) => Math.min(a + 1, options.length - 1)); }
            else if (e.key === "ArrowUp") { e.preventDefault(); setActive((a) => Math.max(a - 1, 0)); }
            else if (e.key === "Enter") { e.preventDefault(); if (options[active] && !options[active].disabled) pick(options[active]); else if (query) setTried(true); }
            else if (e.key === "Escape") { setOpen(false); }
          }}
        />
        {err && (
          <p id={`${id}-err`} role="alert" data-testid="ssk-pin-error" className="mt-1 text-xs text-[var(--severity-error-fg)]">
            “{query}” is not a skill name. {err}
          </p>
        )}
        {open && options.length > 0 && (
          <ul
            id={listId}
            role="listbox"
            aria-label="Skills to pin"
            data-testid="ssk-pin-listbox"
            className="absolute left-0 right-0 z-10 mt-1 max-h-[260px] overflow-y-auto rounded-lg border border-[var(--border-secondary)] bg-[var(--bg-secondary)] py-1 shadow-lg"
          >
            {options.map((o, i) => (
              <li
                key={o.key}
                id={`${listId}-${i}`}
                role="option"
                aria-selected={i === active}
                aria-disabled={o.disabled ? true : undefined}
                data-testid={o.free ? "ssk-opt-free" : `ssk-opt-${o.name}`}
                onMouseDown={(e) => { e.preventDefault(); pick(o); }}
                onMouseEnter={() => setActive(i)}
                className={`flex min-h-[36px] cursor-pointer flex-col justify-center px-3 py-1 ${i === active ? "bg-[var(--bg-hover)]" : ""} ${o.disabled ? "cursor-not-allowed opacity-60" : ""}`}
              >
                <span className={`text-[13px] ${o.free ? "font-semibold" : "font-mono"} text-[var(--text-primary)]`}>{o.label}</span>
                <span className="truncate text-[11px] text-[var(--text-secondary)]" title={o.meta}>
                  {o.disabled ? `Cannot be pinned: ${o.disabled}` : o.meta}
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>
      {scanFailed && (
        <p data-testid="ssk-scan-failed" className="text-xs text-[var(--text-secondary)]">
          The skill list could not be read. Type a skill name to pin it.
        </p>
      )}
    </div>
  );
}

/** Pure view: fields + notices for one config snapshot. */
export function SkillSearchView({
  cfg,
  draft,
  setDraft,
  ring,
}: {
  cfg: SkillSearchConfig;
  draft: Draft;
  setDraft: (d: Draft) => void;
  ring?: (node: ReactNode) => ReactNode;
}) {
  const wrap = ring ?? ((n: ReactNode) => n);
  const enabled = draft.enabled ?? cfg.defaults.enabled;
  const hint = draft.hint ?? cfg.defaults.hint;
  const pinned = draft.pinned ?? cfg.defaults.pinned;
  const set = (k: keyof Draft, v: Draft[keyof Draft] | undefined) => {
    const next = { ...draft } as Record<string, unknown>;
    if (v === undefined) delete next[k];
    else next[k] = v;
    setDraft(next as Draft);
  };
  const off = !enabled;
  const locked = cfg.corrupt;
  return wrap(
    <div className="flex flex-col gap-3" data-testid="ssk-section">
      {cfg.contextManagerInstalled === false && (
        <SettingsNotice tone="warning" testId="ssk-not-installed">
          The context manager pi extension is not installed, so these settings do nothing yet. Install @blackbelt-technology/pi-dashboard-context-manager in Add-ons.
        </SettingsNotice>
      )}
      {cfg.envOverride !== null && (
        <SettingsNotice tone="warning" testId="ssk-env-override">
          The dashboard server runs with PI_CONTEXT_MANAGER_SKILLS={cfg.envOverride}. Sessions it starts use that value, not the switch below.
        </SettingsNotice>
      )}
      {cfg.corrupt && (
        <SettingsNotice tone="error" testId="ssk-corrupt">
          {cfg.filePath} is not valid JSON, so nothing can be saved. Fix the file in an editor, then reopen this page.
        </SettingsNotice>
      )}
      <SettingsNotice tone="info" testId="ssk-scope">
        Applies to new sessions. A project's .pi/dashboard/context_manager.json or PI_CONTEXT_MANAGER_SKILLS overrides it; pi must start in a folder where it is on.
      </SettingsNotice>
      <ToggleField
        label="Search-only skills"
        keyLabel="skills.enabled"
        value={enabled}
        onChange={(v) => set("enabled", v)}
        onLabel="On"
        offLabel="Off"
        disabled={locked}
        state={draft.enabled === undefined ? "default" : "changed"}
        onReset={draft.enabled === undefined ? undefined : () => set("enabled", undefined)}
        hint="Name only the pinned skills in each prompt; the model finds the rest with skill_search. Saves about 88K characters per message at 190 skills, but a fitting skill is picked somewhat less often."
        testIds={{ control: "ssk-enabled", state: "ssk-enabled-state", reset: "ssk-enabled-reset" }}
      />
      <ToggleField
        label="Suggest likely skills"
        keyLabel="skills.hint"
        value={hint}
        onChange={(v) => set("hint", v)}
        disabled={off || locked}
        state={draft.hint === undefined ? "default" : "changed"}
        onReset={draft.hint === undefined ? undefined : () => set("hint", undefined)}
        hint="Adds up to 3 skill names matching your message as a hidden note to the model."
        testIds={{ control: "ssk-hint", state: "ssk-hint-state" }}
      />
      <FieldShell
        label="Pinned skills"
        keyLabel="skills.pinned"
        stacked
        disabled={off || locked}
        state={draft.pinned === undefined ? "default" : "changed"}
        onReset={draft.pinned === undefined ? undefined : () => set("pinned", undefined)}
        hint={off ? "Used when search-only skills is on." : "Always named in the prompt, in this order. A project without a pinned skill skips it."}
        testIds={{ state: "ssk-pinned-state", reset: "ssk-pinned-reset" }}
        control={({ id, describedBy }) => (
          <PinnedPicker id={id} describedBy={describedBy} value={pinned} offered={cfg.picker} disabled={off || locked} scanFailed={cfg.scanFailed} onChange={(v) => set("pinned", v)} />
        )}
      />
    </div>,
  );
}

/** Host-mounted container: loads GET /config, buffers edits, commits through the host Save bar (PUT). */
export function SkillSearchSettings({ ring }: { ring?: (node: ReactNode) => ReactNode }) {
  const [cfg, setCfg] = useState<SkillSearchConfig | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [draft, setDraft] = useState<Draft>({});
  useEffect(() => {
    fetch(CONFIG_URL)
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status}`))))
      .then((c: SkillSearchConfig) => { setCfg(c); setDraft(c.skills); })
      .catch((e: unknown) => setLoadError(e instanceof Error ? e.message : String(e)));
  }, []);
  const isDirty = cfg !== null && JSON.stringify(draft) !== JSON.stringify(cfg.skills);
  const commit = useCallback(async () => {
    const r = await fetch(CONFIG_URL, { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify(draft) });
    if (!r.ok) throw new Error(`Save failed (HTTP ${r.status})`);
    const c = (await r.json()) as SkillSearchConfig;
    setCfg(c);
    setDraft(c.skills);
  }, [draft]);
  const reset = useCallback(() => setDraft(cfg?.skills ?? {}), [cfg]);
  useSettingsDraftSource({ id: "plugin:skill-search-settings", isDirty, commit, reset, saveLabel: "Save" } as Parameters<typeof useSettingsDraftSource>[0]);
  if (loadError) return <SettingsNotice tone="error" testId="ssk-load-error">Skill search settings could not be loaded ({loadError}).</SettingsNotice>;
  if (!cfg) return <p className="text-xs text-[var(--text-secondary)]">Loading…</p>;
  return <SkillSearchView cfg={cfg} draft={draft} setDraft={setDraft} ring={ring} />;
}
