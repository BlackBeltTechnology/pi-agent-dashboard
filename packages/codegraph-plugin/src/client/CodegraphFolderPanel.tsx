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
 * See change: add-codegraph-code-plane (tasks 5.4, 6.5; ui-plan surface 1).
 */
import { SafeLink, useT } from "@blackbelt-technology/dashboard-plugin-runtime";
import { mdiArrowLeft } from "@mdi/js";
import { Icon } from "@mdi/react";
import type React from "react";
import { useLocation } from "wouter";
import type { CodegraphBinaryState, CodegraphIndexSummary, CodegraphStatus } from "../shared/codegraph-plugin-types.js";
import { CODEGRAPH_SETTINGS_PATH } from "./codegraph-api.js";
import { deriveRowState, type RowState } from "./row-state.js";
import { useCodegraphBinary } from "./useCodegraphBinary.js";
import { useCodegraphStats } from "./useCodegraphStats.js";

type T = ReturnType<typeof useT>;

const BTN =
  "focus-ring inline-flex items-center gap-1.5 rounded-md border px-3 h-8 text-xs font-medium border-[var(--border-secondary)] bg-[var(--bg-tertiary)] text-[var(--text-primary)] hover:bg-[var(--bg-hover)] disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer";
const BTN_PRIMARY = "focus-ring inline-flex items-center gap-1.5 rounded-md border px-3 h-8 text-xs font-medium tint-action-blue disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer";
const PILL = "inline-flex items-center gap-1 rounded-full border px-2 py-px text-[11px] font-semibold whitespace-nowrap";
const TONE = {
  ok: "border-[var(--severity-success-border)] bg-[var(--severity-success-bg)] text-[var(--severity-success-fg)]",
  warn: "border-[var(--severity-warning-border)] bg-[var(--severity-warning-bg)] text-[var(--severity-warning-fg)]",
  info: "border-[var(--severity-info-border)] bg-[var(--severity-info-bg)] text-[var(--severity-info-fg)]",
  neutral: "border-[var(--severity-neutral-border)] bg-[var(--severity-neutral-bg)] text-[var(--severity-neutral-fg)]",
} as const;

const SEC = "px-4 py-3 border-b border-[var(--border-subtle)]";
const SEC_H = "text-[11px] font-semibold uppercase tracking-wide text-[var(--text-secondary)] mb-2";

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
  const open = state !== "not-installed" && !busy;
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

function IndexSection({ state, index, t }: { state: RowState; index: CodegraphIndexSummary | null; t: T }): React.ReactElement {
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
      {body}
    </div>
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
  const code = i.status?.lastError ?? i.status?.indexError ?? i.error ?? "unknown";
  return t("errJobFailed", { code }, `Last run failed: ${code}`);
}

export function CodegraphFolderPanel({ cwd, onBack }: { cwd: string; onBack: () => void }): React.ReactElement {
  const t = useT();
  const bin = useCodegraphBinary();
  const { status, loading, error, denied, acting, actionError, run } = useCodegraphStats(cwd);
  const state = deriveRowState({ binary: bin.binary, binaryError: bin.error, status, denied, statusError: error });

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

  return (
    <Shell cwd={cwd} onBack={onBack}>
      <StatusStrip bin={bin.binary} state={state} index={index} t={t} />
      <BinaryLine bin={bin.binary} t={t} />
      {blocked ? <Blocker t={t} /> : <IndexSection state={state} index={index} t={t} />}
      {errorText && (
        <div role="alert" className="px-4 py-2 text-xs border-b border-[var(--border-subtle)] text-[var(--severity-error-fg)]" data-testid="codegraph-error">
          {errorText}
          {status?.lastErrorDetail ? <span className="block mt-1 font-mono text-[11px] text-[var(--text-secondary)]">{status.lastErrorDetail}</span> : null}
        </div>
      )}
      <Guidance t={t} />
      {/* Footer: the folder's own actions (disabled, not removed, when blocked) + a settled word. */}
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
        {blocked && <span className="text-[11px] text-[var(--text-secondary)]">{t("noBinaryFooter", undefined, "no binary on this host — install it in Settings")}</span>}
        <span className="ml-auto text-xs text-[var(--text-secondary)]" aria-live="polite" data-testid="codegraph-settled">
          {settledWord(state, index, t)}
        </span>
      </div>
    </Shell>
  );
}
