// PROPOSED bag-mode plugin client parts (mock code; the plugin does not exist yet).
// Built only from runtime parts: `ComposerContextGroup` (composer-context-group), the `ui:popover`
// primitive, the settings kit (`SettingsStatusPill`, `SettingsFacts`, `SettingsNotice`,
// `SettingsCopyButton`, `SettingsGroup`, `NumberField`) and theme tokens. The Settings part registers
// with the host Save bar through `useSettingsDraftSource`, like QuotaSettings.
// See change: add-bag-mode-plugin (design D6, specs/bag-mode "Status visibility").
import { ComposerContextGroup } from "@rt/slot-consumers.tsx";
import {
  NumberField,
  SettingsCopyButton,
  SettingsFacts,
  SettingsGroup,
  SettingsNotice,
  SettingsStatusPill,
  type SettingsStatusTone,
} from "@rt/settings-fields.tsx";
import { useSettingsDraftSource } from "@rt/settings-draft-context.tsx";
import { useUiPrimitive } from "@rt/ui-primitive-context.tsx";
import {
  mdiBagPersonalOutline,
  mdiBatteryAlertVariantOutline,
  mdiCoffeeOutline,
  mdiShieldAlertOutline,
  mdiThermometerAlert,
  mdiWrenchOutline,
} from "@mdi/js";
import { Icon } from "@mdi/react";
import { type ReactNode, useCallback, useId, useRef, useState } from "react";

// -- Wire shape (GET /api/plugins/bag-mode/status and the `bag_mode_status` broadcast) ----------

export type BagState = "setup" | "off" | "armed" | "awake" | "cooling" | "stopped";
export type StopReason = "temperature" | "cpu" | "thermal" | "battery" | "time" | "sensor" | "work-done" | "user";
export interface Limits {
  tempLimitC: number;
  batteryFloorPct: number;
  maxDurationMin: number;
  idleGraceMin: number;
}
/** One inventory row of the running OS (design D9). `kind`: run = needed to arm; setup = permission/helper; optional = feature dropped. */
export interface ToolRow {
  id: string;
  label: string;
  purpose: string;
  kind: "run" | "setup" | "optional";
  found: boolean;
  path?: string;
  note?: string;
}
export interface BagStatus {
  state: BagState;
  tools: ToolRow[];
  readings: { tempC: number | null; batteryPct: number | null; onBattery: boolean; thermal: "nominal" | "fair" | "serious" | "critical" | null; cpuC?: number | null; gpuC?: number | null };
  /** Tool process groups paused by the heat stage (design D12). */
  pausedGroups?: number;
  /** Sleep was already off when Bag mode would have turned it off (design D11): nothing changed, nothing reverted. */
  outside?: boolean;
  limits: Limits;
  /** Minutes left before the time limit (keeping awake only). */
  timeLeftMin?: number;
  busySessions: number;
  /** Last stop; `safety` = one of the five safety stops (raises the toast). */
  stop?: { reason: StopReason; text: string; at: string; safety: boolean };
  /** macOS does not require a password right after display sleep. */
  weakLock: boolean;
  installCommand: string;
}

export const DEFAULT_LIMITS: Limits = { tempLimitC: 40, batteryFloorPct: 20, maxDurationMin: 120, idleGraceMin: 10 };
export const BOUNDS: Record<keyof Limits, [number, number]> = {
  tempLimitC: [35, 45],
  batteryFloorPct: [10, 50],
  maxDurationMin: [15, 480],
  idleGraceMin: [1, 60],
};

const hm = (min: number) => `${Math.floor(min / 60)}:${String(min % 60).padStart(2, "0")}`;
const STOP_ICON: Partial<Record<StopReason, string>> = { temperature: mdiThermometerAlert, cpu: mdiThermometerAlert, thermal: mdiThermometerAlert, battery: mdiBatteryAlertVariantOutline };

function look(s: BagStatus): { word: string; icon: string; tone: SettingsStatusTone; pill: string; lede: string } {
  switch (s.state) {
    case "setup":
      return { word: "Setup", icon: mdiWrenchOutline, tone: "warning", pill: "Setup required", lede: "Bag mode needs a one-time helper before it can keep the Mac awake." };
    case "off":
      return { word: "Off", icon: mdiBagPersonalOutline, tone: "neutral", pill: "Off", lede: "The Mac sleeps as usual when you close the lid." };
    case "armed":
      return { word: "Armed", icon: mdiBagPersonalOutline, tone: "info", pill: "Armed", lede: "Sleep stays on until a session starts working. Then the Mac stays awake with the lid closed." };
    case "awake":
      return s.outside
        ? { word: "Awake (yours)", icon: mdiCoffeeOutline, tone: "success", pill: "Already on", lede: "Sleep was already turned off outside Bag mode (for example in Vorssaint). Bag mode guards the heat and battery but will not turn sleep back on." }
        : { word: `Awake · ${hm(s.timeLeftMin ?? 0)}`, icon: mdiCoffeeOutline, tone: "success", pill: "Keeping awake", lede: "Sessions are working, so the Mac stays awake with the lid closed. It sleeps at the first safety stop." };
    case "cooling":
      return { word: `Cooling · ${s.pausedGroups ?? 0}`, icon: mdiThermometerAlert, tone: "warning", pill: "Paused: cooling", lede: "It got hot, so builds and tests are paused. pi keeps running. They resume by themselves when the Mac has cooled down." };
    case "stopped":
      return { word: "Stopped", icon: STOP_ICON[s.stop?.reason ?? "sensor"] ?? mdiShieldAlertOutline, tone: "warning", pill: "Stopped", lede: "A safety stop turned sleep back on. Bag mode stays off until you arm it again." };
  }
}

const SOFT_BTN =
  "focus-ring inline-flex min-h-[32px] items-center gap-1 rounded-md border border-[var(--border-secondary)] bg-[var(--bg-tertiary)] px-3 text-[12px] font-semibold text-[var(--text-primary)] hover:bg-[var(--bg-hover)] disabled:cursor-not-allowed disabled:opacity-60";
const PRIMARY_BTN =
  "focus-ring inline-flex min-h-[32px] items-center gap-1 rounded-md border border-[var(--accent-primary)]/40 bg-[var(--accent-primary)]/20 px-3 text-[12px] font-semibold text-[var(--accent-primary)] hover:bg-[var(--accent-primary)]/30 disabled:cursor-not-allowed disabled:opacity-60";

/** Missing items needed to arm (run kind). */
export const missingRun = (s: BagStatus) => s.tools.filter((t) => t.kind === "run" && !t.found);

// -- Popover body ----------------------------------------------------------------------------------

export function BagModePopoverBody({ status, onArm, onDisarm, onLimits, onResume = () => {} }: { status: BagStatus; onArm: () => void; onDisarm: () => void; onLimits?: () => void; onResume?: () => void }) {
  const l = look(status);
  const titleId = useId();
  const r = status.readings;
  const armedish = status.state === "armed" || status.state === "awake" || status.state === "cooling";
  const facts: [ReactNode, ReactNode][] = [];
  if (status.state !== "setup") {
    facts.push(["Battery temp.", r.tempC === null ? "unreadable" : `${r.tempC.toFixed(1)} °C (stop at ${status.limits.tempLimitC} °C)`]);
    facts.push(["Battery", r.batteryPct === null ? "unreadable" : `${r.batteryPct} % ${r.onBattery ? "on battery" : "charging"} (stop at ${status.limits.batteryFloorPct} %)`]);
    if (r.cpuC !== undefined) facts.push(["CPU / GPU", r.cpuC === null ? "no sensor (install macmon)" : `${r.cpuC.toFixed(1)} °C / ${(r.gpuC ?? 0).toFixed(1)} °C (pause at 90 / 85 °C)`]);
    facts.push(["Thermal state", r.thermal ?? "unreadable"]);
    if (status.state === "cooling") facts.push(["Paused", `${status.pausedGroups ?? 0} build/test process groups (resume at 75 / 70 °C)`]);
    if (status.state === "awake") facts.push(["Time left", `${hm(status.timeLeftMin ?? 0)} of ${hm(status.limits.maxDurationMin)}`]);
    facts.push(["Working sessions", String(status.busySessions)]);
  }
  return (
    <div
      aria-labelledby={titleId}
      data-testid="bag-popover"
      className="flex w-[320px] max-w-[calc(100vw-16px)] flex-col gap-3 rounded-lg border border-[var(--border-secondary)] bg-[var(--bg-secondary)] p-3 text-[var(--text-primary)] shadow-lg"
    >
      <div className="flex items-center justify-between gap-2">
        <h3 id={titleId} className="m-0 text-sm font-semibold">Bag mode</h3>
        <SettingsStatusPill tone={l.tone} testId="bag-popover-pill">{l.pill}</SettingsStatusPill>
      </div>
      <p className="m-0 text-[12px] text-[var(--text-secondary)]">{l.lede}</p>

      {status.state === "setup" && missingRun(status).length ? (
        <SettingsNotice tone="error" testId="bag-missing-tools">
          <span>Bag mode cannot run: {missingRun(status).length === 1 ? "this tool is" : "these tools are"} missing.</span>
          <ul className="m-0 mt-1 list-none p-0">
            {missingRun(status).map((t) => (
              <li key={t.id}><code className="font-mono">{t.label}</code>, {t.purpose}{t.note ? ` (${t.note})` : ""}</li>
            ))}
          </ul>
        </SettingsNotice>
      ) : status.state === "setup" ? (
        <SettingsNotice tone="warning" testId="bag-setup">
          <span>Run this once in Terminal. It asks for your password and allows only <code>pmset -a disablesleep 0|1</code>.</span>
          <code data-testid="bag-install-cmd" className="mt-1 block break-all rounded bg-[var(--bg-tertiary)] px-2 py-1 font-mono text-[11px] text-[var(--text-primary)]">
            {status.installCommand}
          </code>
          <div className="mt-1"><SettingsCopyButton text={status.installCommand} label="Copy command" testId="bag-copy-cmd" /></div>
        </SettingsNotice>
      ) : null}

      {status.state === "stopped" && status.stop ? (
        <SettingsNotice tone="warning" testId="bag-stop">
          Stopped at {status.stop.at}: {status.stop.text}. Sleep is back on.
        </SettingsNotice>
      ) : null}
      {status.state === "off" && status.stop && !status.stop.safety ? (
        <p data-testid="bag-last-stop" className="m-0 text-[12px] text-[var(--text-secondary)]">Last run ended at {status.stop.at}: {status.stop.text}.</p>
      ) : null}

      {facts.length ? <SettingsFacts rows={facts} testId="bag-facts" /> : null}

      {status.weakLock && status.state !== "setup" ? (
        <SettingsNotice tone="warning" testId="bag-weak-lock">
          The screen will not lock when you close the lid. Set System Settings ▸ Lock Screen ▸ "Require password after screen saver begins or display is turned off" to Immediately.
        </SettingsNotice>
      ) : null}

      <div className="flex items-center justify-between gap-2">
        {onLimits ? (
          <button type="button" className="focus-ring rounded text-[12px] text-[var(--text-secondary)] underline hover:text-[var(--text-primary)]" onClick={onLimits} data-testid="bag-limits">
            Safety limits…
          </button>
        ) : <span />}
        {armedish ? (
          <span className="flex gap-2">
            {status.state === "cooling" ? <button type="button" className={SOFT_BTN} onClick={onResume} data-testid="bag-resume">Resume now</button> : null}
            <button type="button" className={SOFT_BTN} onClick={onDisarm} data-testid="bag-disarm">Disarm</button>
          </span>
        ) : (
          <button type="button" className={PRIMARY_BTN} onClick={onArm} disabled={status.state === "setup"} data-testid="bag-arm">
            {status.state === "stopped" ? "Arm again" : "Arm"}
          </button>
        )}
      </div>
    </div>
  );
}

// -- Composer chip -----------------------------------------------------------------------------------

/** The `composer-context-group` contribution: one chip button that opens the popover. */
export function BagModeChip({ status, onChange, ring, startOpen }: { status: BagStatus; onChange?: (s: BagStatus) => void; ring?: (n: ReactNode) => ReactNode; startOpen?: boolean }) {
  const Popover = useUiPrimitive("ui:popover");
  const btn = useRef<HTMLButtonElement | null>(null);
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const [open, setOpen] = useState(!!startOpen);
  const l = look(status);
  const close = useCallback(() => {
    setOpen(false);
    btn.current?.focus();
  }, []);
  const set = (next: Partial<BagStatus>) => onChange?.({ ...status, ...next });
  const lit = status.state !== "off" && status.state !== "setup";
  const chip = (
    <button
      ref={(el) => {
        btn.current = el;
        if (el && el !== anchor) setAnchor(el);
      }}
      type="button"
      data-testid="bag-chip"
      data-state={status.state}
      aria-haspopup="dialog"
      aria-expanded={open}
      aria-label={`Bag mode: ${l.word}${status.weakLock && lit ? ", screen lock warning" : ""}`}
      onClick={() => setOpen((o) => !o)}
      className={`focus-ring inline-flex min-h-6 items-center gap-1.5 whitespace-nowrap rounded px-1.5 text-[12px] hover:bg-[var(--bg-hover)] ${lit ? "text-[var(--text-primary)]" : "text-[var(--text-secondary)]"}`}
    >
      <Icon path={l.icon} size={0.55} aria-hidden="true" />
      <span className="font-semibold">{l.word}</span>
      {status.weakLock && lit ? (
        <span aria-hidden="true" data-testid="bag-chip-lock" className="rounded border border-[var(--severity-warning-border)] bg-[var(--severity-warning-bg)] px-1 text-[10px] font-bold text-[var(--severity-warning-fg)]">!</span>
      ) : null}
    </button>
  );
  return (
    <ComposerContextGroup label="Bag mode" testId="bag-context-group">
      {ring ? ring(chip) : chip}
      {open && anchor ? (
        <Popover anchorEl={anchor} onDismiss={close}>
          <BagModePopoverBody
            status={status}
            onArm={() => set({ state: "armed", stop: undefined })}
            onDisarm={() => set({ state: "off", stop: { reason: "user", text: "disarmed by you", at: "10:41", safety: false } })}
            onLimits={noop}
            onResume={() => set({ state: "awake", pausedGroups: 0 })}
          />
        </Popover>
      ) : null}
    </ComposerContextGroup>
  );
}
const noop = () => {};

// -- Settings page body -----------------------------------------------------------------------------

const FIELD: { key: keyof Limits; label: string; unit: string; hint: string }[] = [
  { key: "tempLimitC", label: "Battery temperature limit", unit: "°C", hint: "Sleep turns back on at or above this battery temperature. 35–45 °C." },
  { key: "batteryFloorPct", label: "Battery floor", unit: "%", hint: "On battery only: sleep turns back on at or below this charge. 10–50 %." },
  { key: "maxDurationMin", label: "Longest stay awake", unit: "min", hint: "Hard cap for one armed run, however busy the sessions are. 15–480 min." },
  { key: "idleGraceMin", label: "Idle grace", unit: "min", hint: "How long no session may work before Bag mode ends with \"work done\". 1–60 min." },
];

export function outOfRange(key: keyof Limits, v: number): string | null {
  const [lo, hi] = BOUNDS[key];
  if (Number.isNaN(v)) return "Enter a number.";
  return v < lo || v > hi ? `Use a value from ${lo} to ${hi}.` : null;
}

export function BagModeSettingsView({ status, draft, setDraft, ring, onCheck = noop }: { status: BagStatus; draft: Limits; setDraft: (d: Limits) => void; ring?: (n: ReactNode) => ReactNode; onCheck?: () => void }) {
  const l = look(status);
  const body = (
    <section data-testid="bag-settings" className="space-y-3 text-xs text-[var(--text-secondary)]">
      <SettingsGroup title="Status" collapsible={false} actions={<SettingsStatusPill tone={l.tone} testId="bag-settings-pill">{l.pill}</SettingsStatusPill>}>
        <p className="m-0 text-[12px]">{l.lede} Arm it from the Bag mode chip under the message box.</p>
        {status.state === "setup" ? (
          <SettingsNotice tone="warning" testId="bag-settings-setup">
            <span>Run this once in Terminal to install the sleep helper:</span>
            <code className="mt-1 block break-all rounded bg-[var(--bg-tertiary)] px-2 py-1 font-mono text-[11px] text-[var(--text-primary)]">{status.installCommand}</code>
            <div className="mt-1"><SettingsCopyButton text={status.installCommand} label="Copy command" /></div>
          </SettingsNotice>
        ) : null}
        {status.weakLock ? (
          <SettingsNotice tone="warning" testId="bag-settings-weak-lock">
            The screen will not lock when you close the lid: macOS does not ask for a password right after the display sleeps.
          </SettingsNotice>
        ) : null}
      </SettingsGroup>
      <SettingsGroup
        title="Required tools"
        collapsible={false}
        help="Everything Bag mode uses on this Mac. It only checks that each one exists; it never runs a command that changes anything."
        actions={<button type="button" className={SOFT_BTN} onClick={onCheck} data-testid="bag-tools-check">Check again</button>}
      >
        <ul data-testid="bag-tools" className="m-0 flex list-none flex-col divide-y divide-[var(--border-secondary)] p-0">
          {status.tools.map((t) => (
            <li key={t.id} data-testid={`bag-tool-${t.id}`} className="flex items-start justify-between gap-3 py-1.5">
              <div className="min-w-0">
                <div className="font-mono text-[12px] text-[var(--text-primary)]">{t.label}</div>
                <div className="text-[11px]">
                  {t.purpose}
                  {t.kind === "optional" ? " (optional)" : ""}
                  {t.found && t.path && t.path !== t.label ? <> · <span className="font-mono">{t.path}</span></> : null}
                  {t.note ? <> · {t.note}</> : null}
                </div>
              </div>
              <SettingsStatusPill tone={t.found ? "success" : t.kind === "optional" ? "neutral" : "error"}>
                {t.found ? "Found" : t.kind === "setup" ? "Not set up" : "Missing"}
              </SettingsStatusPill>
            </li>
          ))}
        </ul>
      </SettingsGroup>
      <SettingsGroup title="Safety limits" collapsible={false} help="The first limit reached turns sleep back on and disarms Bag mode. An unreadable sensor, macOS thermal pressure and a dashboard crash always stop it too.">
        {FIELD.map((f) => (
          <NumberField
            key={f.key}
            configKey={f.key}
            label={f.label}
            unit={f.unit}
            hint={f.hint}
            allowEmpty
            step={1}
            value={draft[f.key]}
            error={outOfRange(f.key, draft[f.key])}
            state={draft[f.key] === DEFAULT_LIMITS[f.key] ? "default" : "changed"}
            onReset={draft[f.key] === DEFAULT_LIMITS[f.key] ? undefined : () => setDraft({ ...draft, [f.key]: DEFAULT_LIMITS[f.key] })}
            onChange={(v) => setDraft({ ...draft, [f.key]: v })}
            testIds={{ control: `bag-${f.key}` }}
          />
        ))}
      </SettingsGroup>
    </section>
  );
  return <>{ring ? ring(body) : body}</>;
}

/** The `settings-section` claim: draft buffered into the host Save bar; out-of-range values cannot be saved. */
export function BagModeSettings({ status: initial, ring }: { status: BagStatus; ring?: (n: ReactNode) => ReactNode }) {
  // "Check again" re-probes; in the mock the user has just installed what was missing.
  const [status, setStatus] = useState(initial);
  const onCheck = useCallback(() => setStatus((s) => ({ ...s, tools: s.tools.map((t) => ({ ...t, found: true, path: t.path ?? t.label })) })), []);
  const [saved, setSaved] = useState<Partial<Limits>>({});
  const base = { ...DEFAULT_LIMITS, ...saved };
  const [draft, setDraft] = useState<Limits>(base);
  const isDirty = (Object.keys(draft) as (keyof Limits)[]).some((k) => draft[k] !== base[k]);
  const commit = useCallback(async () => {
    const bad = (Object.keys(draft) as (keyof Limits)[]).find((k) => outOfRange(k, draft[k]));
    if (bad) throw new Error(`${bad} out of range`);
    setSaved({ ...draft });
  }, [draft]);
  const reset = useCallback(() => setDraft({ ...DEFAULT_LIMITS, ...saved }), [saved]);
  useSettingsDraftSource({ id: "plugin:bag-mode", isDirty, commit, reset });
  return <BagModeSettingsView status={status} draft={draft} setDraft={setDraft} ring={ring} onCheck={onCheck} />;
}
