/**
 * The completion-test controls of one Connected row: the Test button, the line under the row, the inline
 * "Test with another model…" picker, and the hook that runs one test and merges its answer with the
 * server's last result. Shared by AuthRow and CustomEndpointRow; the pill itself is ProviderHealthPill.
 * See change: add-provider-completion-test (spec: provider-auth-ui; accepted mock 2026-12-10-provider-completion-test).
 */
import { SettingsActionError } from "@blackbelt-technology/dashboard-plugin-runtime";
import { mdiAlert, mdiLoading, mdiPlayCircleOutline } from "@mdi/js";
import { Icon } from "@mdi/react";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import { type CompletionHealth, fetchTestModels, type ProviderTestBody, type ProviderTestModelsResponse, testProviderCompletion } from "../../lib/api/providers-api.js";
import { t as i18nT } from "../../lib/i18n/i18n.js";
import { BTN, CONTROL } from "./kit/index.js";
import { completionLine } from "./provider-completion-view.js";

/** The fresher of the server's last result and this row's own last answer. */
const newest = (a?: CompletionHealth, b?: CompletionHealth): CompletionHealth | undefined => (a && b ? (b.testedAt >= a.testedAt ? b : a) : (a ?? b));

export interface RowCompletionTest {
  /** The result to show: the fresher of the server's and this row's last answer. */
  completion: CompletionHealth | undefined;
  /** A test of this row is running (this click) or the server reports one (and the follow bound has not passed). */
  testing: boolean;
  /** Model of the test this row asked for last (picker choice); `undefined` when the server picked. */
  askedModel: string | undefined;
  /** A refused / failed request or a busy answer, in words. */
  error: string | null;
  run: (model?: string) => Promise<void>;
}

/** Runs one completion test of a row (single-flight per row) and merges its answer; never throws, never dispatches the credential-change event. */
export function useRowCompletionTest(args: { source: ProviderTestBody["source"]; id: string; completion?: CompletionHealth; serverTesting?: boolean; gaveUp: boolean }): RowCompletionTest {
  const { source, id } = args;
  const [running, setRunning] = useState(false);
  const [local, setLocal] = useState<CompletionHealth | undefined>(undefined);
  const [askedModel, setAskedModel] = useState<string | undefined>(undefined);
  const [error, setError] = useState<string | null>(null);
  const inFlight = useRef(false);
  const mounted = useRef(true);
  // Re-arm on (re)mount: StrictMode's dev double-mount runs the cleanup once.
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);
  // A new server-side test (credential change) makes this row's own older answer stale.
  useEffect(() => {
    if (args.serverTesting) setLocal(undefined);
  }, [args.serverTesting]);

  const run = useCallback(async (model?: string) => {
    if (inFlight.current) return;
    inFlight.current = true;
    setRunning(true);
    setAskedModel(model);
    setError(null);
    const result = await testProviderCompletion(source, id, model);
    inFlight.current = false;
    if (!mounted.current) return;
    setRunning(false);
    if (!result.ok) setError(result.error);
    else if (result.result.outcome === "busy") setError(i18nT("providers.test.busy", undefined, "Too many tests of this provider right now. Try again in a moment."));
    else setLocal(result.result);
  }, [source, id]);

  return {
    completion: newest(args.completion, local),
    testing: running || (args.serverTesting === true && !args.gaveUp),
    askedModel,
    error,
    run,
  };
}

/** The row's Test button: icon + "Test" (icon-only below `sm`, named "Test <name>"); disabled and "Testing…" while running. */
export function TestButton({ rowId, name, testing, onClick }: { rowId: string; name: string; testing: boolean; onClick: () => void }) {
  const testingLabel = i18nT("providers.test.testing", undefined, "Testing…");
  return (
    <button
      type="button"
      className={`${BTN} disabled:opacity-50`}
      disabled={testing}
      onClick={onClick}
      data-testid={`provider-test-${rowId}`}
      aria-label={testing ? testingLabel : i18nT("providers.test.testRow", { name }, `Test ${name}`)}
      title={i18nT("providers.test.hint", undefined, "Send one tiny prompt through the dashboard server to check that a model answers")}
    >
      <Icon path={testing ? mdiLoading : mdiPlayCircleOutline} size={0.55} className={testing ? "animate-spin motion-reduce:animate-none" : undefined} aria-hidden />
      <span className="hidden sm:inline">{testing ? testingLabel : i18nT("providers.test.test", undefined, "Test")}</span>
    </button>
  );
}

const LINE = "truncate pl-[30px] text-[12px] text-[var(--text-secondary)]";

/** The one line under a tested row: progress, the last result, or the request's own error. */
export function TestResultLine({ rowId, test, fromServer, notTestableText }: {
  rowId: string;
  test: RowCompletionTest;
  /** Environment rows: the test ran from the dashboard server. */
  fromServer: boolean;
  /** Shown when the row can never be tested (no result will ever arrive). */
  notTestableText?: string;
}) {
  const errorId = useId();
  if (test.testing) {
    const text = test.askedModel
      ? i18nT("providers.test.asking", { model: test.askedModel }, `Asking ${test.askedModel}…`)
      : i18nT("providers.test.askingAuto", undefined, "Asking the automatic model…");
    return <div className={LINE} data-testid={`provider-test-line-${rowId}`}>{text}</div>;
  }
  if (test.error) {
    return (
      <div className="pl-[30px]">
        <SettingsActionError id={errorId} testId={`provider-test-error-${rowId}`} details={null}>
          {test.error}
        </SettingsActionError>
      </div>
    );
  }
  const line = completionLine(test.completion, { fromServer, now: Date.now() });
  if (!line) {
    return notTestableText ? <div className={LINE} data-testid={`provider-test-line-${rowId}`}>{notTestableText}</div> : null;
  }
  if (line.kind === "warning") {
    return (
      <div className="flex items-center gap-1 pl-[30px] text-xs text-[var(--severity-warning-fg)]" data-testid={`provider-test-line-${rowId}`}>
        <Icon path={mdiAlert} size={0.45} aria-hidden />
        {line.text}
      </div>
    );
  }
  if (line.kind === "error") {
    return (
      <div className="pl-[30px]">
        <SettingsActionError id={errorId} testId={`provider-test-error-${rowId}`} details={line.details ?? null}>
          {line.text}
        </SettingsActionError>
      </div>
    );
  }
  return <div className={LINE} data-testid={`provider-test-line-${rowId}`}>{line.text}</div>;
}

type PickerState = { phase: "loading" } | { phase: "error"; message: string } | { phase: "ready"; data: ProviderTestModelsResponse };

const AUTO = "";

/** The inline "Test with another model…" picker under the row (not a dialog, no portal). */
export function TestModelPicker({ rowId, source, id, onRun, onCancel }: {
  rowId: string;
  source: ProviderTestBody["source"];
  id: string;
  onRun: (model?: string) => void;
  onCancel: () => void;
}) {
  const [state, setState] = useState<PickerState>({ phase: "loading" });
  const [choice, setChoice] = useState(AUTO);
  const selectId = useId();
  useEffect(() => {
    let live = true;
    void fetchTestModels(source, id).then((r) => {
      if (live) setState(r.ok ? { phase: "ready", data: r.data } : { phase: "error", message: r.error });
    });
    return () => { live = false; };
  }, [source, id]);

  const ready = state.phase === "ready" ? state.data : null;
  const empty = ready !== null && ready.auto === null && ready.models.length === 0;
  return (
    <div
      className="ml-[30px] flex flex-wrap items-center gap-2 rounded-md border border-[var(--border-secondary)] bg-[var(--bg-primary)] p-2"
      data-testid={`provider-test-picker-${rowId}`}
    >
      {state.phase === "loading" && <span className="text-[12px] text-[var(--text-secondary)]">{i18nT("providers.test.loadingModels", undefined, "Loading models…")}</span>}
      {state.phase === "error" && <span role="alert" className="text-[12px] text-[var(--severity-error-fg)]">{state.message}</span>}
      {empty && <span className="text-[12px] text-[var(--text-secondary)]">{i18nT("providers.test.noModels", undefined, "No models to choose from for this provider.")}</span>}
      {ready && !empty && (
        <>
          <label className="text-[12px] text-[var(--text-secondary)]" htmlFor={selectId}>{i18nT("providers.test.model", undefined, "Model")}</label>
          <select id={selectId} className={`${CONTROL} min-w-0 flex-1`} value={choice} onChange={(e) => setChoice(e.target.value)} data-testid={`provider-test-model-${rowId}`}>
            <option value={AUTO}>
              {ready.auto
                ? i18nT("providers.test.automatic", { model: ready.auto.model, why: ready.auto.why }, `Automatic (${ready.auto.model} · ${ready.auto.why})`)
                : i18nT("providers.test.automaticPlain", undefined, "Automatic")}
            </option>
            {ready.models.map((m) => <option key={m} value={m}>{m}</option>)}
          </select>
          <button type="button" className={BTN} onClick={() => onRun(choice === AUTO ? undefined : choice)} data-testid={`provider-run-test-${rowId}`}>
            {i18nT("providers.test.run", undefined, "Run test")}
          </button>
        </>
      )}
      <button type="button" className={BTN} onClick={onCancel}>{i18nT("common.cancel", undefined, "Cancel")}</button>
    </div>
  );
}
