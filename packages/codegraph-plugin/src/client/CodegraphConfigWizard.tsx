/**
 * CodegraphConfigWizard — first setup / "Reconfigure" of a project's `codegraph.json`, inside the folder panel.
 *
 * Steps (accepted mockup `2026-12-12-codegraph-config-wizard`): 1 starting point (radio group: the stack preset the
 * server resolved from marker files, the current file when there is one, or empty) · 2 what gets indexed (per-folder
 * counts from the dry scan, ALWAYS labelled approximate; re-scanned, debounced, as the lists are edited) · 3 the three
 * editable pattern lists. Save = `PUT config` (file only) then `POST init` (the job registry builds the index), unless
 * a long-lived CodeGraph process owns the index (`rebuildMustWait`): then the config is saved and no job starts.
 *
 * A11y: native radios in a labelled `radiogroup`, labelled textareas, `aria-live` count line, `role=alert` errors,
 * heading focused on open, Escape cancels; every state is a word, never colour alone.
 *
 * See change: codegraph-project-config-wizard (task 3.4).
 */
import { useT } from "@blackbelt-technology/dashboard-plugin-runtime";
import type React from "react";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import type { CodegraphConfigLists, CodegraphConfigResponse, CodegraphConfigSaveResponse, CodegraphPresetResponse, CodegraphScanResponse } from "../shared/codegraph-plugin-types.js";
import { CodegraphApiError, fetchCodegraphConfig, fetchCodegraphPreset, saveCodegraphConfig, scanCodegraphConfig, startCodegraphJob } from "./codegraph-api.js";
import { BTN, BTN_PRIMARY, PILL, SEC, SEC_H, TONE } from "./codegraph-ui.js";

type T = ReturnType<typeof useT>;

/** Idle time after the last edit before the dry scan re-runs. */
export const SCAN_DEBOUNCE_MS = 300;

type Choice = "current" | "detected" | "empty" | "custom";
type Field = keyof CodegraphConfigLists;
const EMPTY_LISTS: CodegraphConfigLists = { exclude: [], include: [], deprioritize: [] };

const FIELD_CLASS = "w-full rounded-md border border-[var(--border-secondary)] bg-[var(--bg-primary)] px-2 py-1 font-mono text-xs text-[var(--text-primary)] min-h-[64px] focus-ring";

const toText = (l: string[]): string => l.join("\n");
const toList = (text: string): string[] => text.split("\n").map((s) => s.trim()).filter((s) => s.length > 0);
const norm = (p: string): string => p.replace(/^\.\//, "").replace(/\/+$/, "");
const errText = (e: unknown): string => (e instanceof CodegraphApiError ? (e.detail ? `${e.code}: ${e.detail}` : e.code) : e instanceof Error ? e.message : String(e));

type Loaded = { kind: "loading" } | { kind: "error"; message: string } | { kind: "ready"; config: CodegraphConfigResponse; preset: CodegraphPresetResponse };

export interface CodegraphConfigWizardProps {
  cwd: string;
  /** Cancel / Escape. */
  onClose: () => void;
  /** The file was written (and the index job started unless `rebuildMustWait`). */
  onSaved: (result: CodegraphConfigSaveResponse) => void;
}

/** Keyed by `cwd`: a folder change remounts, so `written`/`scannedOnce` and the loaded/scan/error state never leak across folders. */
export function CodegraphConfigWizard(props: CodegraphConfigWizardProps): React.ReactElement {
  return <CodegraphConfigWizardBody key={props.cwd} {...props} />;
}

function CodegraphConfigWizardBody({ cwd, onClose, onSaved }: CodegraphConfigWizardProps): React.ReactElement {
  const t = useT();
  const uid = useId();
  const headingRef = useRef<HTMLHeadingElement>(null);
  const [loaded, setLoaded] = useState<Loaded>({ kind: "loading" });
  const [choice, setChoice] = useState<Choice>("detected");
  const [text, setText] = useState<Record<Field, string>>({ exclude: "", include: "", deprioritize: "" });
  const [scan, setScan] = useState<CodegraphScanResponse | null>(null);
  const [scanning, setScanning] = useState(false);
  const [scanError, setScanError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  /** The file now exists (an earlier click of Save wrote it): a retry must overwrite it. */
  const written = useRef(false);

  useEffect(() => headingRef.current?.focus(), []);

  // Load the current file + the resolved preset once.
  useEffect(() => {
    const ac = new AbortController();
    Promise.all([fetchCodegraphConfig(cwd, ac.signal), fetchCodegraphPreset(cwd, ac.signal)]).then(
      ([config, preset]) => {
        const start: CodegraphConfigLists = config.exists ? config : preset;
        setText({ exclude: toText(start.exclude), include: toText(start.include), deprioritize: toText(start.deprioritize) });
        setChoice(config.exists ? "current" : "detected");
        setLoaded({ kind: "ready", config, preset });
      },
      (e: unknown) => {
        if (!ac.signal.aborted) setLoaded({ kind: "error", message: errText(e) });
      },
    );
    return () => ac.abort();
  }, [cwd]);

  const lists = useMemo<CodegraphConfigLists>(() => ({ exclude: toList(text.exclude), include: toList(text.include), deprioritize: toList(text.deprioritize) }), [text]);
  const listsKey = JSON.stringify(lists);
  const ready = loaded.kind === "ready";

  // Debounced dry scan: the first one runs at once, later ones after the user stops typing; a stale answer is dropped.
  const scannedOnce = useRef(false);
  // biome-ignore lint/correctness/useExhaustiveDependencies: `listsKey` is the serialised `lists` (a stable dependency).
  useEffect(() => {
    if (!ready) return;
    const ac = new AbortController();
    setScanning(true);
    const timer = setTimeout(
      () => {
        scannedOnce.current = true;
        scanCodegraphConfig(cwd, lists, ac.signal).then(
          (r) => {
            setScan(r);
            setScanError(null);
            setScanning(false);
          },
          (e: unknown) => {
            if (ac.signal.aborted) return;
            setScanError(errText(e));
            setScanning(false);
          },
        );
      },
      scannedOnce.current ? SCAN_DEBOUNCE_MS : 0,
    );
    return () => {
      clearTimeout(timer);
      ac.abort();
    };
  }, [cwd, ready, listsKey]);

  const pick = (next: Choice): void => {
    if (loaded.kind !== "ready") return;
    const src: CodegraphConfigLists = next === "current" ? loaded.config : next === "detected" ? loaded.preset : EMPTY_LISTS;
    setText({ exclude: toText(src.exclude), include: toText(src.include), deprioritize: toText(src.deprioritize) });
    setChoice(next);
  };

  const edit = (field: Field, value: string): void => {
    setText((prev) => ({ ...prev, [field]: value }));
    setChoice("custom");
  };

  const save = async (): Promise<void> => {
    if (loaded.kind !== "ready" || saving) return;
    setSaving(true);
    setSaveError(null);
    let result: CodegraphConfigSaveResponse;
    try {
      result = await saveCodegraphConfig(cwd, { ...lists, overwrite: loaded.config.exists || written.current });
      written.current = true;
    } catch (e) {
      setSaveError(e instanceof CodegraphApiError && e.code === "exists" ? t("wizardErrExists", undefined, "codegraph.json already exists. Close and reopen the wizard to reconfigure it.") : t("wizardErrSave", { error: errText(e) }, `Could not save codegraph.json: ${errText(e)}`));
      setSaving(false);
      return;
    }
    if (!result.rebuildMustWait) {
      try {
        await startCodegraphJob(cwd, "init");
      } catch (e) {
        setSaveError(t("wizardErrStart", { error: errText(e) }, `codegraph.json was saved, but the index could not start: ${errText(e)}`));
        setSaving(false);
        return;
      }
    }
    setSaving(false);
    onSaved(result);
  };

  const reconfigure = ready && loaded.config.exists;
  const title = reconfigure ? t("wizardTitleReconfigure", undefined, "Reconfigure Code graph") : t("wizardTitleSetup", undefined, "Set up Code graph");

  return (
    <section
      data-testid="codegraph-wizard"
      aria-labelledby={`${uid}-title`}
      onKeyDown={(e) => {
        if (e.key === "Escape" && !saving) onClose();
      }}
    >
      <div className={SEC}>
        <h2 id={`${uid}-title`} ref={headingRef} tabIndex={-1} data-testid="codegraph-wizard-title" className="m-0 text-sm font-semibold text-[var(--text-primary)] outline-none">
          {title}
        </h2>
        <p className="mt-1 mb-0 text-[11px] text-[var(--text-secondary)]">{t("wizardIntro", undefined, "Choose what the code graph indexes. Saved to codegraph.json in the repo, then the index is rebuilt.")}</p>
      </div>

      {loaded.kind === "loading" && (
        <div className={`${SEC} text-xs text-[var(--text-secondary)]`} role="status" data-testid="codegraph-wizard-loading">
          {t("wizardLoading", undefined, "Loading configuration…")}
        </div>
      )}
      {loaded.kind === "error" && (
        <div className={`${SEC} text-xs text-[var(--severity-error-fg)]`} role="alert" data-testid="codegraph-wizard-load-error">
          {t("wizardErrLoad", { error: loaded.message }, `Could not load the configuration: ${loaded.message}`)}
        </div>
      )}

      {loaded.kind === "ready" && (
        <>
          <PresetStep uid={uid} loaded={loaded} choice={choice} onPick={pick} t={t} />
          <CountsStep uid={uid} lists={lists} scan={scan} scanning={scanning} scanError={scanError} t={t} />
          <div className={SEC}>
            <div className={SEC_H}>{t("wizardStepPatterns", undefined, "3 · Edit patterns")}</div>
            <p id={`${uid}-patterns-hint`} className="mt-0 mb-2 text-[11px] text-[var(--text-secondary)]">
              {t("wizardPatternsHint", undefined, "One pattern per line. Gitignored files are skipped unless listed under Include.")}
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <PatternField id={`${uid}-exclude`} testId="codegraph-wizard-exclude" label={t("wizardFieldExclude", undefined, "Exclude")} hintId={`${uid}-patterns-hint`} value={text.exclude} onChange={(v) => edit("exclude", v)} />
              <PatternField id={`${uid}-include`} testId="codegraph-wizard-include" label={t("wizardFieldInclude", undefined, "Include (override gitignore)")} hintId={`${uid}-patterns-hint`} value={text.include} onChange={(v) => edit("include", v)} />
              <PatternField id={`${uid}-deprioritize`} testId="codegraph-wizard-deprioritize" label={t("wizardFieldDeprioritize", undefined, "Deprioritize")} hintId={`${uid}-patterns-hint`} value={text.deprioritize} onChange={(v) => edit("deprioritize", v)} />
            </div>
          </div>
        </>
      )}

      {saveError && (
        <div role="alert" className="px-4 py-2 text-xs border-b border-[var(--border-subtle)] text-[var(--severity-error-fg)]" data-testid="codegraph-wizard-error">
          {saveError}
        </div>
      )}
      <div className="px-4 py-3 bg-[var(--bg-secondary)] flex flex-wrap items-center gap-2">
        <button type="button" className={BTN_PRIMARY} data-testid="codegraph-wizard-save" disabled={!ready || saving} aria-busy={saving} onClick={() => void save()}>
          {saving ? t("wizardSaving", undefined, "Saving…") : t("wizardSave", undefined, "Save and index")}
        </button>
        <button type="button" className={`${BTN} ml-auto`} data-testid="codegraph-wizard-cancel" disabled={saving} onClick={onClose}>
          {t("wizardCancel", undefined, "Cancel")}
        </button>
      </div>
    </section>
  );
}

function PresetStep({ uid, loaded, choice, onPick, t }: { uid: string; loaded: Extract<Loaded, { kind: "ready" }>; choice: Choice; onPick: (c: Choice) => void; t: T }): React.ReactElement {
  const options: Array<{ id: Exclude<Choice, "custom">; label: string }> = [
    ...(loaded.config.exists ? [{ id: "current" as const, label: t("wizardPresetCurrent", undefined, "Current codegraph.json") }] : []),
    { id: "detected", label: loaded.preset.label },
    // A detected `empty` preset IS the empty choice: no second, duplicate "Empty" radio.
    ...(loaded.preset.id === "empty" ? [] : [{ id: "empty" as const, label: t("wizardPresetEmpty", undefined, "Empty") }]),
  ];
  return (
    <div className={SEC}>
      <div className={SEC_H} id={`${uid}-preset-h`}>
        {t("wizardStepPreset", undefined, "1 · Starting point")}
      </div>
      <div role="radiogroup" aria-labelledby={`${uid}-preset-h`} className="flex flex-wrap gap-2" data-testid="codegraph-wizard-presets">
        {options.map((o) => (
          <label key={o.id} className="relative cursor-pointer">
            <input type="radio" name={`${uid}-preset`} value={o.id} checked={choice === o.id} onChange={() => onPick(o.id)} className="peer sr-only" />
            <span className={`${choice === o.id ? "tint-action-blue" : "border-[var(--border-secondary)] bg-[var(--bg-tertiary)] text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"} inline-flex items-center rounded-md border px-3 h-8 text-xs font-medium peer-focus-visible:outline peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-[var(--focus-ring)]`}>{o.label}</span>
          </label>
        ))}
      </div>
      <p className="mt-2 mb-0 text-[11px] text-[var(--text-secondary)]">
        {t("wizardDetected", { label: loaded.preset.label }, `Detected from the project files: ${loaded.preset.label}. Saved to codegraph.json in the repo.`)}
      </p>
    </div>
  );
}

function CountsStep({ uid, lists, scan, scanning, scanError, t }: { uid: string; lists: CodegraphConfigLists; scan: CodegraphScanResponse | null; scanning: boolean; scanError: string | null; t: T }): React.ReactElement {
  const excluded = new Set(lists.exclude.map(norm));
  return (
    <div className={SEC} aria-busy={scanning}>
      <div className={SEC_H}>{t("wizardStepCounts", undefined, "2 · What gets indexed")}</div>
      {scan && (
        <table className="w-full text-xs" data-testid="codegraph-wizard-counts">
          <caption className="sr-only">{t("wizardCountsCaption", undefined, "Approximate number of files per folder")}</caption>
          <thead>
            <tr className="text-left text-[var(--text-secondary)]">
              <th scope="col" className="font-medium">
                {t("wizardColFolder", undefined, "Folder")}
              </th>
              <th scope="col" className="font-medium text-right">
                {t("wizardColFiles", undefined, "Files (approx.)")}
              </th>
              <th scope="col" className="font-medium text-right">
                {t("wizardColStatus", undefined, "Status")}
              </th>
            </tr>
          </thead>
          <tbody>
            {scan.rows.map((r) => {
              const off = excluded.has(norm(r.folder));
              const [word, tone] = off ? [t("wizardStatusExcluded", undefined, "excluded"), TONE.info] : r.count > 0 ? [t("wizardStatusIndexed", undefined, "indexed"), TONE.ok] : [t("wizardStatusNone", undefined, "no files"), TONE.neutral];
              return (
                <tr key={`${r.kind}:${r.folder}`} className="border-t border-[var(--border-subtle)] text-[var(--text-primary)]">
                  <td className="py-1 font-mono">{r.folder}</td>
                  <td className="py-1 text-right tabular-nums">{r.count.toLocaleString()}</td>
                  <td className="py-1 text-right">
                    <span className={`${PILL} ${tone}`}>{word}</span>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
      <p id={`${uid}-total`} className="mt-2 mb-0 text-[11px] text-[var(--text-secondary)]" aria-live="polite" data-testid="codegraph-wizard-total">
        {totalText(scan, scanning, t)}
      </p>
      {scanError && (
        <p role="alert" className="mt-1 mb-0 text-xs text-[var(--severity-error-fg)]" data-testid="codegraph-wizard-scan-error">
          {t("wizardErrScan", { error: scanError }, `Could not count files: ${scanError}`)}
        </p>
      )}
    </div>
  );
}

/** The aria-live count line: always says the number is approximate. */
function totalText(scan: CodegraphScanResponse | null, scanning: boolean, t: T): string {
  const counting = t("wizardCounting", undefined, "Counting files…");
  if (!scan) return scanning ? counting : "";
  const parts = [t("wizardTotal", { count: scan.total.toLocaleString() }, `≈ ${scan.total.toLocaleString()} files (approximate; exact count after indexing)`)];
  if (scan.truncated) parts.push(t("wizardTruncated", undefined, "partial: scan limit reached"));
  if (scanning) parts.push(counting);
  return parts.join(" · ");
}

function PatternField({ id, testId, label, hintId, value, onChange }: { id: string; testId: string; label: string; hintId: string; value: string; onChange: (v: string) => void }): React.ReactElement {
  return (
    <div className="flex flex-col gap-1 text-[11px] text-[var(--text-secondary)]">
      <label htmlFor={id}>{label}</label>
      <textarea id={id} data-testid={testId} className={FIELD_CLASS} value={value} onChange={(e) => onChange(e.target.value)} aria-describedby={hintId} spellCheck={false} autoCapitalize="off" autoCorrect="off" />
    </div>
  );
}
