/**
 * CodegraphFolderPanel — the per-FOLDER Code Graph dialog body (`shell-overlay-route` `/folder/:encodedCwd/codegraph`).
 *
 * PER-WORKTREE scope only: freshness, pending files, symbols/files/languages, Initialize / Sync now / Force reindex.
 * The host binary appears as ONE compact OUTCOME line (LED + resolved path, or "not found") with a
 * `Manage in Settings →` deep link — never the ladder (that is host-global and lives on the settings section) and never
 * the install action. With no binary the index section is REPLACED by a blocker (CodeGraph is the reader, so the index
 * is unreadable) whose only route forward is the same deep link; the folder's own actions stay visible but disabled.
 *
 * A11y: the claim renders its own exit (`flush` dialogs suppress the built-in ✕); real buttons and a real link; the
 * settled word + job errors are `aria-live` / `role=alert`; every state is a word, never colour alone.
 *
 * `busy` / `owned` (another CodeGraph process holds the index) read as a worded notice with Retry; a recorded failure shows
 * its operation, code and stderr tail; "Set up" / "Reconfigure" opens the config wizard (also via `?setup=1`).
 *
 * See change: add-codegraph-code-plane (tasks 5.4, 6.5; ui-plan surface 1); codegraph-project-config-wizard (tasks 3.2, 3.4).
 */
import { SafeLink, useT } from "@blackbelt-technology/dashboard-plugin-runtime";
import { mdiArrowLeft } from "@mdi/js";
import { Icon } from "@mdi/react";
import type React from "react";
import { useEffect, useRef, useState } from "react";
import { useLocation, useSearch } from "wouter";
import type { CodegraphBinaryState, CodegraphConfigSaveResponse, CodegraphIndexSummary, CodegraphJobKind, CodegraphLockHolder, CodegraphStatus } from "../shared/codegraph-plugin-types.js";
import { CodegraphConfigWizard } from "./CodegraphConfigWizard.js";
import { CODEGRAPH_SETTINGS_PATH, codegraphFolderUrl } from "./codegraph-api.js";
import { BTN, BTN_PRIMARY, PILL, SEC, SEC_H, TONE } from "./codegraph-ui.js";
import { actionFor, deriveRowState, type RowState } from "./row-state.js";
import { useCodegraphBinary } from "./useCodegraphBinary.js";
import { useCodegraphStats } from "./useCodegraphStats.js";

type T = ReturnType<typeof useT>;

function Shell({ cwd, onBack, children }: { cwd: string; onBack: () => void; children: React.ReactNode }): React.ReactElement {
  const t = useT();
  const name = cwd.split("/").pop() || cwd;
  return (
    <div className="flex flex-col h-full overflow-y-auto" data-testid="codegraph-folder-page">
      <div className="px-4 py-2 border-b border-[var(--border-primary)] bg-[var(--bg-primary)] flex items-center gap-2 flex-shrink-0 sticky top-0 z-10">
        <button type="button" onClick={onBack} className="focus-ring text-[var(--text-tertiary)] hover:text-[var(--text-primary)]" aria-label={t("back", undefined, "Back")} title={t("back", undefined, "Back")} data-testid="codegraph-folder-back">
          <Icon path={mdiArrowLeft} size={0.7} aria-hidden="true" />
        </button>
        <span className="text-sm font-medium text-[var(--text-primary)] truncate">{t("codegraphSuffix", { name }, `${name} · Code Graph`)}</span>
      </div>
      {children}
    </div>
  );
}

/** A real link to the global settings page (SPA navigation, but a genuine `<a href>` for keyboard/AT users). */
function SettingsLink({ children, testId, className }: { children: React.ReactNode; testId: string; className: string }): React.ReactElement {
  const [, navigate] = useLocation();
  return (
    <SafeLink
      href={CODEGRAPH_SETTINGS_PATH}
      data-testid={testId}
      className={className}
      onClick={(e) => {
        e.preventDefault();
        navigate(CODEGRAPH_SETTINGS_PATH);
      }}
    >
      {children}
    </SafeLink>
  );
}

const LINK = "focus-ring text-[var(--accent-blue-text)] underline underline-offset-2 text-xs";

function freshnessPill(state: RowState, t: T): React.ReactElement {
  const map: Partial<Record<RowState, [string, keyof typeof TONE]>> = {
    fresh: [t("freshFresh", undefined, "fresh"), "ok"],
    stale: [t("freshStale", undefined, "stale"), "warn"],
    "not-indexed": [t("freshNotIndexed", undefined, "not indexed"), "warn"],
    indexing: [t("freshBuilding", undefined, "building"), "info"],
    busy: [t("freshBusy", undefined, "busy"), "info"],
    owned: [t("freshOwned", undefined, "owned elsewhere"), "info"],
    error: [t("freshFailed", undefined, "index failed"), "warn"],
  };
  const hit = map[state];
  return hit ? <span className={`${PILL} ${TONE[hit[1]]}`}>{hit[0]}</span> : <span className={`${PILL} ${TONE.neutral}`}>{t("freshUnknown", undefined, "index —")}</span>;
}

function Detail({ index, t }: { index: CodegraphIndexSummary; t: T }): React.ReactElement {
  const stale = index.pendingTotal > 0;
  return (
    <>
      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-xs" data-testid="codegraph-index-detail">
        <dt className="text-[var(--text-secondary)]">{t("kvLastBuilt", undefined, "Last built")}</dt>
        <dd className="text-[var(--text-primary)]">{index.lastIndexed ?? t("never", undefined, "never")}</dd>
        <dt className="text-[var(--text-secondary)]">{t("kvPending", undefined, "Pending files")}</dt>
        <dd className="text-[var(--text-primary)]">{stale ? t("pendingChanged", { count: index.pendingTotal }, `${index.pendingTotal} changed since last sync`) : t("pendingNone", undefined, "none")}</dd>
        <dt className="text-[var(--text-secondary)]">{t("kvSymbols", undefined, "Symbols")}</dt>
        <dd className="text-[var(--text-primary)] tabular-nums">{index.nodeCount.toLocaleString()}</dd>
        <dt className="text-[var(--text-secondary)]">{t("kvFiles", undefined, "Files")}</dt>
        <dd className="text-[var(--text-primary)] tabular-nums">{index.fileCount.toLocaleString()}</dd>
        <dt className="text-[var(--text-secondary)]">{t("kvLanguages", undefined, "Languages")}</dt>
        <dd className="text-[var(--text-primary)]">{index.languages.length ? index.languages.join(", ") : "—"}</dd>
      </dl>
      <p className="mt-2 text-[11px] text-[var(--text-secondary)]">
        {stale ? t("syncNote", { count: index.pendingTotal }, `Sync applies the ${index.pendingTotal} pending files incrementally — no full re-parse.`) : t("freshNote", undefined, "Write-hook sync keeps this fresh; connect-time reconcile self-heals a skipped sync.")}
      </p>
    </>
  );
}

/** The word the footer announces (aria-live) once the state settles. */
function settledWord(state: RowState, index: CodegraphIndexSummary | null, t: T): string {
  switch (state) {
    case "not-installed":
      return t("settledNoBinary", undefined, "binary not found");
    case "fresh":
      return t("settledUpToDate", undefined, "up to date");
    case "stale":
      return t("settledPending", { count: index?.pendingTotal ?? 0 }, `${index?.pendingTotal ?? 0} pending files`);
    case "not-indexed":
      return t("settledNoIndex", undefined, "no index in this worktree");
    case "indexing":
      return t("settledWorking", undefined, "working…");
    case "busy":
      return t("settledBusy", undefined, "waiting for another process");
    case "owned":
      return t("settledOwned", undefined, "owned by another process");
    case "denied":
      return t("labelNotAllowedShort", undefined, "not allowed");
    case "error":
      return t("freshFailed", undefined, "index failed");
    default:
      return "";
  }
}

interface FooterFlags {
  showInit: boolean;
  initEnabled: boolean;
  syncEnabled: boolean;
  reindexEnabled: boolean;
  primary: "init" | "sync" | "index" | null;
}

const PRIMARY_ACTION: Partial<Record<RowState, FooterFlags["primary"]>> = { "not-indexed": "init", indexing: "init", stale: "sync", fresh: "index" };

/** Which folder actions are offered/enabled. Blocked (no binary) keeps them visible but disabled. */
function footerFlags(state: RowState, index: CodegraphIndexSummary | null, busy: boolean): FooterFlags {
  // busy/owned: another process holds the index, so only Retry (offered separately) is live.
  const open = state !== "not-installed" && state !== "busy" && state !== "owned" && !busy;
  const initialized = index?.initialized === true;
  const failedBeforeIndex = state === "error" && !initialized;
  const failedAfterIndex = state === "error" && initialized;
  return {
    showInit: state === "not-indexed" || state === "indexing" || failedBeforeIndex,
    initEnabled: open && (state === "not-indexed" || failedBeforeIndex),
    syncEnabled: open && (state === "stale" || state === "error"),
    reindexEnabled: open && (state === "fresh" || state === "stale" || failedAfterIndex),
    primary: failedBeforeIndex ? "init" : (PRIMARY_ACTION[state] ?? null),
  };
}

function StatusStrip({ bin, state, index, t }: { bin: CodegraphBinaryState | null; state: RowState; index: CodegraphIndexSummary | null; t: T }): React.ReactElement {
  const blocked = state === "not-installed";
  const symbols = index?.nodeCount ?? 0;
  const files = index?.fileCount ?? 0;
  const count = index ? t("countSymbolsFiles", { symbols, files }, `${symbols.toLocaleString()} symbols · ${files.toLocaleString()} files`) : t("countNotIndexed", undefined, "0 symbols · not indexed");
  return (
    <div className="px-4 py-2 flex flex-wrap items-center gap-2 border-b border-[var(--border-subtle)]">
      <span data-testid="codegraph-binary-state">
        {bin?.available ? <span className={`${PILL} ${TONE.ok}`}>{t("binPresent", undefined, "binary present")}</span> : <span className={`${PILL} ${TONE.warn}`}>{t("binAbsent", undefined, "binary absent")}</span>}
      </span>
      <span data-testid="codegraph-freshness">{blocked ? <span className={`${PILL} ${TONE.neutral}`}>{t("freshUnknown", undefined, "index —")}</span> : freshnessPill(state, t)}</span>
      <span className="text-xs text-[var(--text-secondary)]" data-testid="codegraph-count">
        {blocked ? "—" : count}
      </span>
      <span className="ml-auto text-xs text-[var(--text-secondary)]" data-testid="codegraph-binary-version">
        {bin?.available ? bin.version : "—"}
      </span>
    </div>
  );
}

/** ONE-LINE binary outcome + the deep link (the ladder is host-global: it lives in Settings). */
function BinaryLine({ bin, t }: { bin: CodegraphBinaryState | null; t: T }): React.ReactElement {
  return (
    <div className="px-4 py-2 flex items-center gap-2 border-b border-[var(--border-subtle)] min-w-0" data-testid="codegraph-binary-status">
      <span aria-hidden="true" className={`inline-block h-2 w-2 shrink-0 rounded-full ${bin?.available ? "bg-[var(--severity-success-fg)]" : "bg-[var(--severity-warning-fg)]"}`} />
      <span className="font-mono text-xs text-[var(--text-secondary)] truncate min-w-0">
        {bin?.available ? bin.path : t("binaryNotFoundLine", undefined, "not found via CODEGRAPH_BIN, PATH or the npm global prefix")}
      </span>
      <SettingsLink testId="codegraph-manage-in-settings" className={`${LINK} ml-auto shrink-0`}>
        {t("manageInSettings", undefined, "Manage in Settings →")}
      </SettingsLink>
    </div>
  );
}

/** With no binary the index section is REPLACED by this blocker; its one route forward is the global surface. */
function Blocker({ t }: { t: T }): React.ReactElement {
  return (
    <div className={SEC} data-testid="codegraph-binary-blocker">
      <div className={SEC_H}>{t("sectionIndex", undefined, "Index · this worktree")}</div>
      <p className="m-0 mb-2 text-xs text-[var(--text-secondary)]">
        {t("blockerBody", undefined, "CodeGraph is not installed on this host, so nothing can be indexed here. The agent falls back to built-in tools (grep / Read) — nothing breaks.")}
      </p>
      <SettingsLink testId="codegraph-install-in-settings" className={`${BTN_PRIMARY} no-underline`}>
        {t("actionInstallInSettings", undefined, "Install CodeGraph in Settings")}
      </SettingsLink>
    </div>
  );
}

/** The worded detail of a folder another process holds (never colour alone; `role=status` so the change is announced). */
function LockNotice({ state, holder, t }: { state: RowState; holder: CodegraphLockHolder | undefined; t: T }): React.ReactElement | null {
  if (state !== "busy" && state !== "owned") return null;
  const pid = holder?.pid ?? "?";
  return (
    <p role="status" className="m-0 mb-2 text-xs text-[var(--text-secondary)]" data-testid="codegraph-lock-notice">
      {state === "busy"
        ? t("busyNote", { pid }, `Another CodeGraph process (pid ${pid}) is writing this index. Waiting for it to finish.`)
        : t("ownedNote", { pid }, `Another CodeGraph process (pid ${pid}) owns this index. A rebuild must wait until it stops.`)}
    </p>
  );
}

function IndexSection({ state, index, holder, t }: { state: RowState; index: CodegraphIndexSummary | null; holder: CodegraphLockHolder | undefined; t: T }): React.ReactElement {
  const files = index?.fileCount ?? 0;
  const symbols = index?.nodeCount ?? 0;
  let body: React.ReactElement;
  if (state === "indexing") {
    body = (
      <div data-testid="codegraph-job-progress">
        <div className="h-1.5 w-full rounded bg-[var(--bg-tertiary)] overflow-hidden" role="progressbar" aria-busy="true" aria-label={t("buildingAria", undefined, "Building index")}>
          <div className="h-full w-1/3 rounded bg-[var(--accent-blue-text)] animate-pulse" />
        </div>
        <p className="mt-2 text-[11px] text-[var(--text-secondary)]">{t("buildingNote", { files, symbols }, `Building index… ${files.toLocaleString()} files · ${symbols.toLocaleString()} symbols so far`)}</p>
      </div>
    );
  } else if (index?.initialized && index.ready) {
    body = <Detail index={index} t={t} />;
  } else {
    body = (
      <>
        <p className="m-0 mb-2 text-xs text-[var(--text-secondary)]">{t("noIndexNote", undefined, "No .codegraph/ index in this worktree. First init parses all source — it runs as a background job.")}</p>
        <p className="m-0 text-[11px] text-[var(--text-secondary)]">{t("perWorktreeNote", undefined, "Indexes are per-worktree; nothing is shared between checkouts.")}</p>
      </>
    );
  }
  return (
    <div className={SEC} data-testid="codegraph-index-section">
      <div className={SEC_H}>{t("sectionIndex", undefined, "Index · this worktree")}</div>
      <LockNotice state={state} holder={holder} t={t} />
      {body}
    </div>
  );
}

/** The recorded cause of a failed build (any process): operation, code, exit code and the stderr tail. */
function FailureDetail({ failure, t }: { failure: NonNullable<CodegraphStatus["lastFailure"]>; t: T }): React.ReactElement {
  const head = [failure.op, failure.code, failure.exitCode != null ? t("failureExit", { code: failure.exitCode }, `exit ${failure.exitCode}`) : null].filter(Boolean).join(" · ");
  return (
    <span className="block mt-1 text-[11px] text-[var(--text-secondary)]" data-testid="codegraph-last-failure">
      <span className="block font-mono">{head}</span>
      {failure.stderr || failure.reason ? <span className="block mt-0.5 font-mono whitespace-pre-wrap break-words">{(failure.stderr ?? failure.reason ?? "").slice(-600)}</span> : null}
    </span>
  );
}

function Guidance({ t }: { t: T }): React.ReactElement {
  return (
    <div className={SEC}>
      <div className={SEC_H}>{t("guidanceHeading", undefined, "Which tool answers what")}</div>
      <ul className="m-0 p-0 list-none grid gap-1.5 text-xs">
        <li className="flex gap-2">
          <code className="shrink-0 text-[var(--text-primary)]">codegraph_explore</code>
          <span className="text-[var(--text-secondary)]">{t("guidanceExplore", undefined, "code questions — where is symbol X defined, who calls it, what breaks if I change it")}</span>
        </li>
        <li className="flex gap-2">
          <code className="shrink-0 text-[var(--text-primary)]">kb_search</code>
          <span className="text-[var(--text-secondary)]">{t("guidanceKb", undefined, "docs questions — how does X work per the docs, where is X documented")}</span>
        </li>
      </ul>
    </div>
  );
}

/** The failed-job / failed-trigger message, or null. */
function errorMessage(i: { actionError: string | null; state: RowState; status: CodegraphStatus | null; error: string | null }, t: T): string | null {
  if (i.actionError) return t("errActionFailed", { code: i.actionError }, `Could not start: ${i.actionError}`);
  if (i.state !== "error") return null;
  const code = i.status?.lastFailure?.code ?? i.status?.lastError ?? i.status?.indexError ?? i.error ?? "unknown";
  return t("errJobFailed", { code }, `Last run failed: ${code}`);
}

interface FooterProps {
  state: RowState;
  status: CodegraphStatus | null;
  flags: FooterFlags;
  blocked: boolean;
  acting: boolean;
  wizardAllowed: boolean;
  trigger: React.RefObject<HTMLButtonElement | null>;
  onSetup: () => void;
  run: (kind: CodegraphJobKind) => void;
  t: T;
}

/** The folder's own actions (disabled, not removed, when blocked), Retry while another process holds the index, the wizard trigger and a settled word. */
function Footer({ state, status, flags, blocked, acting, wizardAllowed, trigger, onSetup, run, t }: FooterProps): React.ReactElement {
  const retry = state === "busy" || state === "owned" ? actionFor(state, status) : null;
  return (
    <div className="mt-auto px-4 py-3 bg-[var(--bg-secondary)] flex flex-wrap items-center gap-2">
      {flags.showInit ? (
        <button type="button" className={BTN_PRIMARY} data-testid="codegraph-init" disabled={!flags.initEnabled} onClick={() => run("init")}>
          {state === "indexing" ? t("initializing", undefined, "Initializing…") : t("actionInitialize", undefined, "Initialize index")}
        </button>
      ) : (
        <button type="button" className={flags.primary === "sync" ? BTN_PRIMARY : BTN} data-testid="codegraph-sync-now" disabled={!flags.syncEnabled} onClick={() => run("sync")}>
          {t("actionSyncNow", undefined, "Sync now")}
        </button>
      )}
      <button type="button" className={flags.primary === "index" ? BTN_PRIMARY : BTN} data-testid="codegraph-reindex-now" disabled={!flags.reindexEnabled} onClick={() => run("index")}>
        {t("actionForceReindex", undefined, "Force reindex")}
      </button>
      {retry?.kind === "job" && (
        <button type="button" className={BTN_PRIMARY} data-testid="codegraph-retry" disabled={acting} onClick={() => run(retry.job)}>
          {t("actionRetry", undefined, "Retry")}
        </button>
      )}
      {wizardAllowed && (
        <button type="button" ref={trigger} className={BTN} data-testid="codegraph-setup-open" onClick={onSetup}>
          {status?.hasConfig ? t("actionReconfigure", undefined, "Reconfigure") : t("actionSetUp", undefined, "Set up")}
        </button>
      )}
      {blocked && <span className="text-[11px] text-[var(--text-secondary)]">{t("noBinaryFooter", undefined, "no binary on this host — install it in Settings")}</span>}
      <span className="ml-auto text-xs text-[var(--text-secondary)]" aria-live="polite" data-testid="codegraph-settled">
        {settledWord(state, status?.index ?? null, t)}
      </span>
    </div>
  );
}

/** Wizard open/close state: opens from `?setup=1` (the row's hint) or the footer button; closing drops the param and refocuses the trigger. */
function useSetupWizard(cwd: string, refetch: () => void) {
  const [, navigate] = useLocation();
  const setupRequested = new URLSearchParams(useSearch()).get("setup") === "1";
  const [open, setOpen] = useState(setupRequested);
  const [saved, setSaved] = useState<CodegraphConfigSaveResponse | null>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const wasOpen = useRef(false);
  useEffect(() => {
    if (setupRequested) setOpen(true);
  }, [setupRequested]);
  useEffect(() => {
    if (wasOpen.current && !open) trigger.current?.focus();
    wasOpen.current = open;
  }, [open]);
  const close = (): void => {
    setOpen(false);
    if (setupRequested) navigate(codegraphFolderUrl(cwd), { replace: true });
  };
  return {
    open,
    saved,
    trigger,
    show: (): void => {
      setSaved(null);
      setOpen(true);
    },
    close,
    // Only a long-lived owner leaves something to tell the user (no job started); otherwise the row state is the feedback.
    onSaved: (result: CodegraphConfigSaveResponse): void => {
      setSaved(result.rebuildMustWait ? result : null);
      close();
      refetch();
    },
  };
}

export function CodegraphFolderPanel({ cwd, onBack }: { cwd: string; onBack: () => void }): React.ReactElement {
  const t = useT();
  const bin = useCodegraphBinary();
  const { status, loading, error, denied, acting, actionError, run, refetch } = useCodegraphStats(cwd);
  const state = deriveRowState({ binary: bin.binary, binaryError: bin.error, status, denied, statusError: error });

  const wiz = useSetupWizard(cwd, refetch);

  if (loading && !status && !bin.binary) {
    return (
      <Shell cwd={cwd} onBack={onBack}>
        <div className="p-4 text-xs text-[var(--text-secondary)]" role="status">
          {t("loadingCodegraph", undefined, "Loading Code Graph…")}
        </div>
      </Shell>
    );
  }

  const blocked = state === "not-installed";
  const index = status?.index ?? null;
  const flags = footerFlags(state, index, state === "indexing" || acting);
  const errorText = blocked ? null : errorMessage({ actionError, state, status, error }, t);
  // The wizard is offered only for a folder-axis state: never without a binary (the blocker stays the only content).
  const wizardAllowed = state !== "denied" && state !== "not-installed" && state !== "loading" && state !== "missing";

  if (wiz.open && wizardAllowed) {
    return (
      <Shell cwd={cwd} onBack={onBack}>
        <StatusStrip bin={bin.binary} state={state} index={index} t={t} />
        <BinaryLine bin={bin.binary} t={t} />
        <CodegraphConfigWizard cwd={cwd} onClose={wiz.close} onSaved={wiz.onSaved} />
      </Shell>
    );
  }

  return (
    <Shell cwd={cwd} onBack={onBack}>
      <StatusStrip bin={bin.binary} state={state} index={index} t={t} />
      <BinaryLine bin={bin.binary} t={t} />
      {wiz.saved && (
        <div role="status" className="px-4 py-2 text-xs border-b border-[var(--border-subtle)] text-[var(--text-primary)]" data-testid="codegraph-config-saved">
          {t("savedMustWait", { pid: wiz.saved.lockHolder?.pid ?? "?" }, `codegraph.json saved. The index was not rebuilt: another CodeGraph process (pid ${wiz.saved.lockHolder?.pid ?? "?"}) owns it. Rebuild after it stops.`)}
        </div>
      )}
      {blocked ? <Blocker t={t} /> : <IndexSection state={state} index={index} holder={status?.lockHolder} t={t} />}
      {errorText && (
        <div role="alert" className="px-4 py-2 text-xs border-b border-[var(--border-subtle)] text-[var(--severity-error-fg)]" data-testid="codegraph-error">
          {errorText}
          {status?.lastFailure ? <FailureDetail failure={status.lastFailure} t={t} /> : null}
          {status?.lastErrorDetail ? <span className="block mt-1 font-mono text-[11px] text-[var(--text-secondary)]">{status.lastErrorDetail}</span> : null}
        </div>
      )}
      <Guidance t={t} />
      <Footer state={state} status={status} flags={flags} blocked={blocked} acting={acting} wizardAllowed={wizardAllowed} trigger={wiz.trigger} onSetup={wiz.show} run={run} t={t} />
    </Shell>
  );
}
