// PROPOSED connected-provider rows with the completion-test health pill (mock code, not app code).
// Built from the real settings kit (`ItemRow`, `BTN`, `CONTROL`) and the runtime pill / error line,
// exactly as `ProviderAuthSection.tsx` composes today's rows. Test is simulated in-page (no fetch):
// a click shows "Testing…" for a moment, then the row's scripted outcome.
// See change: add-provider-completion-test (mockups/ui-plan.md).
import { SettingsActionError, SettingsStatusPill, type SettingsStatusTone } from "@blackbelt-technology/dashboard-plugin-runtime";
import { ClaudeCompatRowControl } from "@app/components/settings/ClaudeCompatControls.tsx";
import { BTN, CONTROL, ItemRow, type MenuAction } from "@app/components/settings/kit/index.ts";
import { mdiAlert, mdiKey, mdiLoading, mdiPlayCircleOutline, mdiRefresh } from "@mdi/js";
import { Icon } from "@mdi/react";
import { type ReactNode, useEffect, useId, useRef, useState } from "react";

export type Outcome =
  | "not-tested" | "testing" | "pending" | "ok" | "rate-limited" | "auth-rejected"
  | "model-unavailable" | "timeout" | "not-usable" | "failed";

export interface TestResult {
  outcome: Outcome;
  model?: string;
  /** Latency in ms (ok). */
  ms?: number;
  /** "just now", "3 min ago" … */
  age?: string;
  status?: number;
  /** Scrubbed upstream error, copied via "Copy details", never shown raw. */
  error?: string;
  /** Registry reason for not-usable, already in words. */
  reason?: string;
}

export type RowKind = "subscription" | "account" | "api-key" | "environment" | "custom";

export interface RowData {
  id: string;
  name: string;
  kind: RowKind;
  /** Meta after the badge, e.g. masked key or `from GEMINI_API_KEY`. */
  meta?: ReactNode;
  /** Text models offered by the picker. */
  models: string[];
  /** The automatic pick and why. */
  auto: { model: string; why: string };
  result: TestResult;
  /** What the next Test produces (defaults to ok on the tested model). */
  next?: TestResult;
  /** Picker's initial choice (a script cannot drive a native select). Default "auto". */
  choice?: string;
  /** The anthropic subscription row keeps today's REAL compat switch (unchanged part, fidelity R2). */
  compat?: boolean;
}

const BADGE: Record<RowKind, string> = {
  subscription: "Subscription",
  account: "Account",
  "api-key": "API key",
  environment: "Environment",
  custom: "Custom endpoint",
};

const PILL: Record<Exclude<Outcome, "testing" | "pending">, { tone: SettingsStatusTone; word: (r: TestResult) => string }> = {
  "not-tested": { tone: "neutral", word: () => "Not tested" },
  ok: { tone: "success", word: () => "Responds" },
  "rate-limited": { tone: "warning", word: () => "Rate-limited" },
  "auth-rejected": { tone: "error", word: (r) => `Key rejected${r.status ? ` · ${r.status}` : ""}` },
  "model-unavailable": { tone: "warning", word: () => "Model unavailable" },
  timeout: { tone: "error", word: () => "No answer" },
  "not-usable": { tone: "warning", word: () => "Not usable" },
  failed: { tone: "error", word: () => "Failed" },
};

export function HealthPillNext({ r }: { r: TestResult }) {
  let pill: ReactNode;
  if (r.outcome === "testing" || r.outcome === "pending") {
    pill = (
      <SettingsStatusPill tone="info" icon={mdiLoading} spinning>
        {r.outcome === "testing" ? "Testing…" : "Waiting for models…"}
      </SettingsStatusPill>
    );
  } else {
    const p = PILL[r.outcome];
    pill = <SettingsStatusPill tone={p.tone}>{p.word(r)}</SettingsStatusPill>;
  }
  return (
    <span role="status" data-testid="health-pill" data-state={r.outcome} className="inline-flex">
      {pill}
    </span>
  );
}

const seconds = (ms: number) => (ms < 1000 ? `${ms} ms` : `${(ms / 1000).toFixed(1)} s`);

const SENTENCE: Partial<Record<Outcome, (r: TestResult) => string>> = {
  "auth-rejected": () => "The provider refused the credential. Sign in again or replace the key with Edit.",
  "model-unavailable": (r) => `${r.model ?? "The model"} is not available on this account. Pick another model from ⋮.`,
  timeout: (r) => `${r.model ?? "The model"} did not answer within 15 s.`,
  failed: () => "The test call failed. Copy the details to see why.",
};

/** The line under the row: last test, progress, warning or the inline error. */
export function ResultLine({ r, kind, rowId }: { r: TestResult; kind: RowKind; rowId: string }) {
  const id = useId();
  const fromServer = kind === "environment" ? " · tested from the dashboard server" : "";
  if (r.outcome === "testing") {
    return <Line testId={`provider-test-line-${rowId}`}>Asking {r.model}…</Line>;
  }
  if (r.outcome === "ok") {
    return (
      <Line testId={`provider-test-line-${rowId}`}>
        <code className="font-mono">{r.model}</code> answered in {seconds(r.ms ?? 0)} · {r.age ?? "just now"}{fromServer}
      </Line>
    );
  }
  if (r.outcome === "rate-limited" || r.outcome === "not-usable") {
    const text = r.outcome === "rate-limited"
      ? "The provider is busy or your quota is used up. Sessions may see the same."
      : r.reason ?? "The dashboard's model runtime cannot use this credential.";
    return (
      <div className="flex items-center gap-1 pl-[30px] text-xs text-[var(--severity-warning-fg)]" data-testid={`provider-test-line-${rowId}`}>
        <Icon path={mdiAlert} size={0.45} aria-hidden />
        {text}
      </div>
    );
  }
  const sentence = SENTENCE[r.outcome];
  if (!sentence) return null;
  return (
    <div className="pl-[30px]">
      <SettingsActionError id={id} testId={`provider-test-error-${rowId}`} details={r.error ?? null}>
        {sentence(r)}
        {fromServer && <span className="text-[var(--text-secondary)]">{fromServer}</span>}
      </SettingsActionError>
    </div>
  );
}

function Line({ children, testId }: { children: ReactNode; testId: string }) {
  return <div className="truncate pl-[30px] text-[12px] text-[var(--text-secondary)]" data-testid={testId}>{children}</div>;
}

/** Optional rings a frame wraps around the parts that change. */
export interface Rings {
  pill?: (n: ReactNode) => ReactNode;
  test?: (n: ReactNode) => ReactNode;
  line?: (n: ReactNode) => ReactNode;
  picker?: (n: ReactNode) => ReactNode;
}
const id = (n: ReactNode) => n;

export function ProviderRowNext({ row, rings = {}, pickerOpen = false }: { row: RowData; rings?: Rings; pickerOpen?: boolean }) {
  const [result, setResult] = useState<TestResult>(row.result);
  const [picker, setPicker] = useState(pickerOpen);
  const [choice, setChoice] = useState(row.choice ?? "auto");
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);

  const testing = result.outcome === "testing";
  const run = (model: string) => {
    if (testing) return; // single-flight: a second click joins the running test
    setPicker(false);
    setResult({ outcome: "testing", model });
    timer.current = setTimeout(() => {
      const next = row.next ?? { outcome: "ok", ms: 640 };
      setResult({ ...next, model: next.model ?? model, age: "just now" });
    }, 1100);
  };
  const testModel = choice === "auto" ? row.auto.model : choice;

  const menu: MenuAction[] = [
    { label: "Test with another model…", onSelect: () => setPicker(true) },
    { label: "Copy details" },
    ...(row.kind === "subscription" || row.kind === "account" ? [{ label: "Sign Out", danger: true }] : [{ label: "Remove", danger: true }]),
  ];

  const testButton = (
    <button
      type="button"
      className={`${BTN} disabled:opacity-50`}
      disabled={testing}
      onClick={() => run(row.auto.model)}
      data-testid={`provider-test-${row.id}`}
      aria-label={testing ? "Testing…" : `Test ${row.name}`}
      title={`Send a tiny prompt to ${row.auto.model} (${row.auto.why})`}
    >
      <Icon path={testing ? mdiLoading : mdiPlayCircleOutline} size={0.55} className={testing ? "animate-spin motion-reduce:animate-none" : undefined} aria-hidden />
      {/* Phone: icon-only so the meta line keeps its room (the label stays as aria-label). */}
      <span className="hidden sm:inline">{testing ? "Testing…" : "Test"}</span>
    </button>
  );

  return (
    <div className="flex flex-col gap-1 py-2 first:pt-0 last:pb-0" data-testid="provider-row" data-row-id={row.id}>
      <ItemRow
        icon={mdiKey}
        title={row.name}
        testId={`provider-${row.id}`}
        meta={<><span data-testid="provider-badge">{BADGE[row.kind]}</span>{row.meta ? <> · {row.meta}</> : null}</>}
        status={(rings.pill ?? id)(<HealthPillNext r={result} />)}
        action={(
          <>
            {row.kind === "custom" && (
              <button type="button" className={BTN}>
                <Icon path={mdiRefresh} size={0.45} aria-hidden />
                Refresh models
              </button>
            )}
            {(rings.test ?? id)(testButton)}
            <button type="button" className={BTN}>Edit</button>
          </>
        )}
        menu={menu}
      />
      {(rings.line ?? id)(<ResultLine r={result} kind={row.kind} rowId={row.id} />)}
      {row.compat && <ClaudeCompatRowControl onSaveFailed={() => {}} />}
      {picker && (rings.picker ?? id)(
        <div className="ml-[30px] flex flex-wrap items-center gap-2 rounded-md border border-[var(--border-secondary)] bg-[var(--bg-primary)] p-2" data-testid={`provider-test-picker-${row.id}`}>
          <label className="text-[12px] text-[var(--text-secondary)]" htmlFor={`pick-${row.id}`}>Model</label>
          <select
            id={`pick-${row.id}`}
            className={`${CONTROL} min-w-0 flex-1`}
            value={choice}
            onChange={(e) => setChoice(e.target.value)}
            data-testid={`provider-test-model-${row.id}`}
          >
            <option value="auto">Automatic ({row.auto.model} · {row.auto.why})</option>
            {row.models.map((m) => <option key={m} value={m}>{m}</option>)}
          </select>
          <button type="button" className={BTN} onClick={() => run(testModel)} data-testid={`provider-run-test-${row.id}`}>Run test</button>
          <button type="button" className={BTN} onClick={() => setPicker(false)}>Cancel</button>
        </div>,
      )}
    </div>
  );
}

/** The "Connected" list body (rows only; the frame supplies the section). */
export function ProposedList({ rows, ringsFor = {}, pickerFor }: { rows: RowData[]; ringsFor?: Record<string, Rings>; pickerFor?: string }) {
  return (
    <>
      {rows.map((r) => <ProviderRowNext key={r.id} row={r} rings={ringsFor[r.id]} pickerOpen={pickerFor === r.id} />)}
    </>
  );
}
