/**
 * Retry settings section — edits pi's OWN native retry policy via
 * GET/PUT /api/pi-retry. Covers all seven fields:
 * `retry.{enabled,maxRetries,baseDelayMs,maxAgentDelayMs}` and
 * `retry.provider.{timeoutMs,maxRetries,maxRetryDelayMs}`.
 *
 * GLOBAL editor only. pi has no persisted per-session retry policy
 * (`setAutoRetryEnabled` delegates to the global setter), so there is no
 * project-scoped or per-session variant. The dashboard keeps no parallel policy
 * and runs no retry loop: raising `maxRetries` is the whole "retry forever"
 * mechanism.
 *
 * Because pi reads its settings only at session construction, saving reloads
 * every connected session so the policy applies at once.
 *
 * Commits through the panel's UNIFIED Save (no private Save button): registers
 * as a draft source so one Save commits every dirty store, the nav rail shows a
 * per-page dirty dot, and the leave guard offers Save / Discard / Cancel. A
 * failing commit throws, so the host keeps this source dirty and names it in
 * the partial-failure message. See change: unify-settings-save-contract.
 *
 * See change: retry-forever-with-stop-control (spec `pi-retry-settings`).
 */
import { useSettingsDraftSource } from "@blackbelt-technology/dashboard-plugin-runtime";
import { mdiAlert, mdiLoading } from "@mdi/js";
import { Icon } from "@mdi/react";
import { useCallback, useEffect, useState } from "react";
import {
  getPiRetryPolicy,
  PI_RETRY_DEFAULTS,
  type PiRetryPolicy,
  putPiRetryPolicy,
} from "../../lib/api/pi-retry-api.js";
import { t as i18nT } from "../../lib/i18n/i18n.js";
import { savedReloadText } from "../../lib/reload-counts-text.js";
import { HelpTip, NumberInput, Row, Switch } from "./kit/index.js";

/** Attempt count above which the tail exceeds a day at default base — warn (never cap). */
const LONG_TAIL_ATTEMPTS = 20;

interface Props {
  /** Injectable for tests. Defaults to the REST helpers. */
  load?: () => Promise<PiRetryPolicy>;
  save?: (p: PiRetryPolicy) => Promise<{ policy: PiRetryPolicy; reloadedSessions: number; deferredSessions?: number }>;
}

/** One decimal at most, trailing zero dropped (`7.4`, `6`). */
const fmt = (n: number) => String(Number(n.toFixed(1)));

/** Coarse span for a total ("about 7.4 min", "6 h"). */
function human(ms: number): string {
  const s = ms / 1000;
  if (s < 60) return `${fmt(s)} s`;
  if (s < 3600) return `${fmt(s / 60)} min`;
  if (s < 86400) return `${fmt(s / 3600)} h`;
  return `${fmt(s / 86400)} days`;
}

type WaitUnit = "s" | "min";

/** A wait exactly as stored: `min` when whole minutes, else `s` with the decimals needed (`901` → `0.901`). */
function showWait(ms: number): { text: string; unit: WaitUnit } {
  if (ms % 60000 === 0) return { text: String(ms / 60000), unit: "min" };
  const frac = String(ms % 1000).padStart(3, "0").replace(/0+$/, "");
  return { text: `${Math.floor(ms / 1000)}${frac ? `.${frac}` : ""}`, unit: "s" };
}

/** Same exact reading with its unit, for the summary line (`0.901 s`, `50 min`). */
const waitLabel = (ms: number) => { const w = showWait(ms); return `${w.text} ${w.unit}`; };

/**
 * An entry in `unit` as integer ms, rounding half up in exact decimal arithmetic (no float truncation).
 * `s` takes at most 3 decimals; NaN for anything that is not a non-negative decimal or is out of range.
 */
function parseWait(text: string, unit: WaitUnit): number {
  const m = /^(\d*)(?:\.(\d+))?$/.exec(text.trim());
  if (!m || (m[1] === "" && m[2] === undefined)) return Number.NaN;
  const frac = m[2] ?? "";
  if (unit === "s" && frac.length > 3) return Number.NaN;
  const digits = BigInt(`${m[1] || "0"}${frac}`);
  const scale = 10n ** BigInt(frac.length);
  const perUnit = unit === "s" ? 1000n : 60000n;
  const ms = (digits * perUnit * 2n + scale) / (2n * scale);
  return ms > BigInt(Number.MAX_SAFE_INTEGER) ? Number.NaN : Number(ms);
}

/** pi's uncapped curve `baseDelayMs · 2^max(0, n-1)`, saturating like pi-ai. */
function uncappedDelay(baseDelayMs: number, attempt: number): number {
  const d = baseDelayMs * 2 ** Math.max(0, attempt - 1);
  return Number.isSafeInteger(d) ? d : Number.MAX_SAFE_INTEGER;
}

export interface RetrySchedule {
  /** Total wait across all attempts (ms). */
  totalMs: number;
  /** First attempt whose uncapped delay exceeds the cap; null when none is clamped. */
  capFromAttempt: number | null;
}

/**
 * pi's capped schedule: delay_n = min(baseDelayMs · 2^(n-1), maxAgentDelayMs),
 * a mirror of pi-ai `retryDelayMs` (`@earendil-works/pi-ai/dist/utils/retry.js`).
 * Iteration stops once the delay stops changing (the cap, or saturation); the
 * remaining attempts are summed in closed form, so a huge legal `maxRetries`
 * never makes the summary O(n). See change: fix-retry-delay-cap.
 */
export function computeSchedule(maxRetries: number, baseDelayMs: number, maxAgentDelayMs: number): RetrySchedule {
  let totalMs = 0;
  let capFromAttempt: number | null = null;
  let last = 0;
  for (let i = 1; i <= maxRetries; i++) {
    const raw = uncappedDelay(baseDelayMs, i);
    const d = Math.min(raw, maxAgentDelayMs);
    if (capFromAttempt === null && raw > maxAgentDelayMs) capFromAttempt = i;
    if (i > 1 && d === last) {
      // Constant from here on: attempts i..maxRetries all wait `d`.
      const remaining = maxRetries - i + 1;
      totalMs += remaining * d;
      break;
    }
    totalMs += d;
    last = d;
  }
  return { totalMs, capFromAttempt };
}

/** Non-negative integer from a form string; NaN when blank/invalid. */
function intOf(s: string): number {
  return s.trim() === "" ? Number.NaN : Number(s);
}

/** A wait field: what the box shows, its unit, and the ms it stands for (the stored value until edited; NaN when invalid). */
interface Wait { text: string; unit: WaitUnit; ms: number }
const waitOf = (ms: number): Wait => ({ ...showWait(ms), ms });
const edited = (w: Wait, text: string): Wait => ({ ...w, text, ms: parseWait(text, w.unit) });

interface FormState {
  enabled: boolean;
  maxRetries: string;
  baseDelay: Wait;
  maxAgentDelay: Wait;
  provTimeoutMs: string; // blank = omitted (SDK default)
  provMaxRetries: string;
  provMaxRetryDelay: Wait;
}

/** Validate the form. Returns the first blocking message, else null. */
function validate(f: FormState): string | null {
  const mr = intOf(f.maxRetries);
  const bd = f.baseDelay.ms;
  const pmr = intOf(f.provMaxRetries);
  const pmd = f.provMaxRetryDelay.ms;
  if (!Number.isInteger(mr) || mr < 0) {
    return i18nT("retry.errMaxRetries", undefined, "Max attempts must be a non-negative integer.");
  }
  if (!Number.isInteger(bd) || bd < 1) {
    return i18nT("retry.errBaseDelay", undefined, "First wait must be at least 1 ms (in s, at most 3 decimals).");
  }
  const cap = f.maxAgentDelay.ms;
  if (!Number.isInteger(cap) || cap < 0) {
    return i18nT("retry.errMaxAgentDelay", undefined, "Longest wait must be a number, 0 or more (in s, at most 3 decimals).");
  }
  if (f.provTimeoutMs.trim() !== "") {
    const pt = intOf(f.provTimeoutMs);
    if (!Number.isInteger(pt) || pt < 1) {
      return i18nT("retry.errProvTimeout", undefined,
        "Provider timeout must be a positive integer (ms), or blank for the SDK default.");
    }
  }
  if (!Number.isInteger(pmr) || pmr < 0) {
    return i18nT("retry.errProvMaxRetries", undefined,
      "Provider retries must be a non-negative integer.");
  }
  if (!Number.isInteger(pmd) || pmd < 0) {
    return i18nT("retry.errProvMaxDelay", undefined,
      "Longest server-requested wait must be a number, 0 or more (in s, at most 3 decimals). 0 removes the limit.");
  }
  return null;
}

function toPolicy(f: FormState): PiRetryPolicy {
  const timeoutMs = f.provTimeoutMs.trim() === "" ? undefined : Number(f.provTimeoutMs);
  return {
    enabled: f.enabled,
    maxRetries: Number(f.maxRetries),
    baseDelayMs: f.baseDelay.ms,
    maxAgentDelayMs: f.maxAgentDelay.ms,
    provider: {
      ...(timeoutMs !== undefined ? { timeoutMs } : {}),
      maxRetries: Number(f.provMaxRetries),
      maxRetryDelayMs: f.provMaxRetryDelay.ms,
    },
  };
}

/** One kit number row (unit inside the box); `value` stays text so a blank or invalid entry is validated, not coerced. */
function NumField({
  label, hint, testId, value, onChange, disabled, unit, keyName, def, placeholder,
}: {
  label: string; hint?: string; testId: string; value: string;
  onChange: (v: string) => void; disabled?: boolean; unit?: string; keyName?: string; def?: string; placeholder?: string;
}) {
  return (
    <Row indent label={label} help={hint} keyName={keyName} def={def} disabled={disabled} testId={testId}>
      <NumberInput label={label} testId={`${testId}-input`} value={value} unit={unit} onChange={onChange} disabled={disabled} placeholder={placeholder} />
    </Row>
  );
}

/** ONE muted summary line (schedule + cap) and the long-tail warning. */
function RetrySummary({ maxRetries, baseDelayMs, maxAgentDelayMs, schedule }: { maxRetries: number; baseDelayMs: number; maxAgentDelayMs: number; schedule: RetrySchedule | null }) {
  if (!schedule) return null;
  const longTail = maxRetries > LONG_TAIL_ATTEMPTS;
  const capFrom = schedule.capFromAttempt;
  return (
    <>
      <p data-testid="retry-summary" className="text-[12px] text-[var(--text-secondary)]">
        {maxRetries === 0
          ? i18nT("retry.summaryNone", undefined, "No retries · the turn fails on the first provider error")
          : <>
              {i18nT("retry.summary", { total: human(schedule.totalMs), first: waitLabel(baseDelayMs) },
                `Gives up after about ${human(schedule.totalMs)} · waits double from ${waitLabel(baseDelayMs)}`)}
              {capFrom !== null && i18nT("retry.summaryCap", { cap: waitLabel(maxAgentDelayMs), n: capFrom },
                `, capped at ${waitLabel(maxAgentDelayMs)} from try ${capFrom}`)}
            </>}
      </p>
      {longTail && (
        <div data-testid="retry-longtail-warning" className="flex items-start gap-2 rounded border border-[var(--severity-warning-border)] bg-[var(--severity-warning-bg)] px-3 py-2 text-xs text-[var(--severity-warning-fg)]">
          <Icon path={mdiAlert} size={0.6} className="mt-0.5 shrink-0" />
          <span>
            {i18nT("retry.longTailWarning", { n: maxRetries, total: human(schedule.totalMs) },
              `${maxRetries} attempts can keep one turn alive for about ${human(schedule.totalMs)}. That is allowed — Stop ends it instantly — but the tail is long.`)}
          </span>
        </div>
      )}
    </>
  );
}

/** One of the three agent-level fields: label above a number box, unit inside. A field row (`testId`); input `${testId}-input`. */
function Field({ label, hint, testId, value, unit, onChange, disabled }: {
  label: string; hint?: string; testId: string; value: string; unit?: string; onChange: (v: string) => void; disabled?: boolean;
}) {
  return (
    <div data-field-row="" data-testid={testId} role="group" aria-label={label} className={`flex flex-col gap-1 ${disabled ? "opacity-50" : ""}`}>
      <span className="flex items-center gap-1 text-[12px] font-semibold text-[var(--text-secondary)]">
        {label}
        {hint && <HelpTip label={label}>{hint}</HelpTip>}
      </span>
      <NumberInput label={label} testId={`${testId}-input`} value={value} unit={unit} onChange={onChange} disabled={disabled} />
    </div>
  );
}

export function RetrySettingsSection({ load = getPiRetryPolicy, save = putPiRetryPolicy }: Props) {
  const [form, setForm] = useState<FormState>({
    enabled: PI_RETRY_DEFAULTS.enabled,
    maxRetries: String(PI_RETRY_DEFAULTS.maxRetries),
    baseDelay: waitOf(PI_RETRY_DEFAULTS.baseDelayMs),
    maxAgentDelay: waitOf(PI_RETRY_DEFAULTS.maxAgentDelayMs),
    provTimeoutMs: "",
    provMaxRetries: String(PI_RETRY_DEFAULTS.provider.maxRetries),
    provMaxRetryDelay: waitOf(PI_RETRY_DEFAULTS.provider.maxRetryDelayMs),
  });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  // Loaded policy as a form snapshot — the dirty baseline for the unified Save.
  // Null until the first load resolves, so a pending read never reads as dirty.
  const [originalForm, setOriginalForm] = useState<FormState | null>(null);

  const patch = useCallback((p: Partial<FormState>) => setForm((f) => ({ ...f, ...p })), []);

  useEffect(() => {
    let alive = true;
    load()
      .then((p) => {
        if (!alive) return;
        const loaded: FormState = {
          enabled: p.enabled,
          maxRetries: String(p.maxRetries),
          baseDelay: waitOf(p.baseDelayMs),
          maxAgentDelay: waitOf(p.maxAgentDelayMs ?? PI_RETRY_DEFAULTS.maxAgentDelayMs),
          provTimeoutMs: p.provider.timeoutMs === undefined ? "" : String(p.provider.timeoutMs),
          provMaxRetries: String(p.provider.maxRetries),
          provMaxRetryDelay: waitOf(p.provider.maxRetryDelayMs),
        };
        setForm(loaded);
        setOriginalForm(loaded);
      })
      .catch(() => { /* keep defaults on read failure */ })
      .finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, [load]);

  const validationError = validate(form);
  const mr = intOf(form.maxRetries);
  const bd = form.baseDelay.ms;
  const cap = form.maxAgentDelay.ms;
  const schedule = validationError ? null : computeSchedule(mr, bd, cap);

  // Dirty vs the loaded policy — string compare so an invalid in-progress edit
  // still counts as dirty (toPolicy would yield NaN and hide it).
  const isDirty = originalForm !== null && JSON.stringify(form) !== JSON.stringify(originalForm);

  // Unified-Save commit. THROWS on invalid input so `Promise.allSettled` in the
  // host marks this source failed, keeps it dirty, and lists it in
  // `settings.savePartialFail` instead of reporting a false success.
  const commit = useCallback(async () => {
    const v = validate(form);
    if (v) { setError(v); setStatus(null); throw new Error(v); }
    setError(null);
    setStatus(null);
    try {
      const res = await save(toPolicy(form));
      setOriginalForm(form);
      setStatus(savedReloadText("retry", res.reloadedSessions, res.deferredSessions));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      throw e;
    }
  }, [form, save]);

  // Discard → restore the loaded policy.
  const reset = useCallback(() => {
    setForm((f) => originalForm ?? f);
    setError(null);
    setStatus(null);
  }, [originalForm]);

  // page: "sessions" — must match the tab this section renders on, or the dirty
  // dot lands on the wrong nav item. Retry lives under Sessions because its
  // observable effect is on a session (waiting / attempt n / countdown / Stop).
  useSettingsDraftSource({ id: "pi-retry", page: "sessions", isDirty, commit, reset });

  const [showProvider, setShowProvider] = useState(false);

  if (loading) {
    return (
      <Row label={i18nT("retry.rowLabel", undefined, "Retry when the provider fails")} testId="retry">
        <span data-testid="retry-settings-section" className="flex items-center gap-2 text-[12px] text-[var(--text-secondary)]">
          <Icon path={mdiLoading} size={0.6} className="animate-spin" />
          {i18nT("common.loading", undefined, "Loading…")}
        </span>
      </Row>
    );
  }
  return (
    <div data-testid="retry-settings-section" className="flex flex-col divide-y divide-[var(--border-secondary)] [&>*]:py-2.5">
      <Row
        label={i18nT("retry.rowLabel", undefined, "Retry when the provider fails")}
        testId="retry"
        keyName="retry.enabled"
        help={i18nT("retry.rowHelp", undefined, "pi tries again after short-lived provider errors such as overload or a dropped connection. These are pi's own settings: they are global, also apply to pi sessions started outside the dashboard, and saving reloads connected sessions so they take effect right away.")}
      >
        <Switch label={i18nT("retry.rowLabel", undefined, "Retry when the provider fails")} testId="retry-enabled-toggle" checked={form.enabled} onChange={(v) => patch({ enabled: v })} />
      </Row>
      <div role="group" aria-label={i18nT("retry.groupLabel", undefined, "Retry options")} className="flex flex-col divide-y divide-[var(--border-secondary)] !py-0 [&>*]:py-2.5">
        <div data-testid="retry-fields" className="flex flex-wrap gap-x-4 gap-y-2 px-2">
          <Field label={i18nT("retry.maxAttempts", undefined, "Tries")}
            hint={i18nT("retry.maxAttemptsHint", undefined, "How many times to try again before the turn fails.")}
            testId="retry-maxretries" value={form.maxRetries} onChange={(v) => patch({ maxRetries: v })} disabled={!form.enabled} />
          <Field label={i18nT("retry.baseDelay", undefined, "First wait")}
            hint={i18nT("retry.baseDelayHint", undefined, "The wait doubles after each try, up to the longest wait.")}
            testId="retry-basedelay" value={form.baseDelay.text} unit={form.baseDelay.unit}
            onChange={(v) => patch({ baseDelay: edited(form.baseDelay, v) })} disabled={!form.enabled} />
          <Field label={i18nT("retry.maxAgentDelay", undefined, "Longest wait")}
            hint={i18nT("retry.maxAgentDelayHint", undefined, "Caps every wait.")}
            testId="retry-maxdelay" value={form.maxAgentDelay.text} unit={form.maxAgentDelay.unit}
            onChange={(v) => patch({ maxAgentDelay: edited(form.maxAgentDelay, v) })} disabled={!form.enabled} />
        </div>
        <RetrySummary maxRetries={mr} baseDelayMs={bd} maxAgentDelayMs={cap} schedule={schedule} />
        <Row indent label={i18nT("retry.providerTitle", undefined, "Provider request controls")} testId="retry-provider-row" disabled={!form.enabled}>
          <button
            type="button"
            className="focus-ring text-[12px] font-semibold text-[var(--accent-primary)] hover:underline disabled:opacity-40"
            aria-expanded={showProvider}
            data-reveals="retry-provider-timeout retry-provider-maxretries retry-provider-maxdelay"
            disabled={!form.enabled}
            onClick={() => setShowProvider(!showProvider)}
          >
            {showProvider ? i18nT("common.hide", undefined, "Hide") : i18nT("common.show", undefined, "Show")}
          </button>
        </Row>
        {showProvider && (
          <div data-testid="retry-provider-group" className="flex flex-col divide-y divide-[var(--border-secondary)] !py-0 [&>*]:py-2.5">
            <NumField
              label={i18nT("retry.provTimeout", undefined, "Request timeout")}
              hint={i18nT("retry.provTimeoutHint", undefined, "Empty = the SDK's own default.")}
              keyName="retry.provider.timeoutMs"
              unit="ms"
              testId="retry-provider-timeout"
              value={form.provTimeoutMs}
              onChange={(v) => patch({ provTimeoutMs: v })}
              disabled={!form.enabled}
              placeholder={i18nT("retry.sdkDefault", undefined, "SDK default")}
            />
            <NumField
              label={i18nT("retry.provMaxRetries", undefined, "Provider-side retries")}
              keyName="retry.provider.maxRetries" def="0"
              testId="retry-provider-maxretries"
              value={form.provMaxRetries}
              onChange={(v) => patch({ provMaxRetries: v })}
              disabled={!form.enabled}
            />
            <NumField
              label={i18nT("retry.provMaxDelay", undefined, "Longest server-requested wait")}
              hint={i18nT("retry.provMaxDelayHint", undefined, "0 removes the limit.")}
              keyName="retry.provider.maxRetryDelayMs" def="1 min"
              testId="retry-provider-maxdelay"
              unit={form.provMaxRetryDelay.unit}
              value={form.provMaxRetryDelay.text}
              onChange={(v) => patch({ provMaxRetryDelay: edited(form.provMaxRetryDelay, v) })}
              disabled={!form.enabled}
            />
            <div data-testid="retry-provider-note" className="flex items-start gap-2 rounded border border-[var(--severity-warning-border)] bg-[var(--severity-warning-bg)] px-3 py-2 text-xs text-[var(--severity-warning-fg)]">
              <Icon path={mdiAlert} size={0.6} className="mt-0.5 shrink-0" />
              <span>
                {i18nT("retry.providerInvisibleWait", undefined,
                  "A wait taken inside the provider layer emits no event: the session renders as ordinary streaming, with no attempt count and no countdown.")}
              </span>
            </div>
          </div>
        )}
      </div>
      {(validationError || error) && (
        <div data-testid="retry-error" className="text-xs text-[var(--severity-error-fg)]">
          {validationError ?? error}
        </div>
      )}
      {status && (
        <div data-testid="retry-save-status" className="text-xs text-[var(--accent-green)]">{status}</div>
      )}
    </div>
  );
}
