/**
 * CodegraphFolderSection — `sidebar-folder-section` + `worktree-card-section` claim (ONE component, two placements,
 * exactly like `FolderKbSection`).
 *
 * The pill is STATE-ONLY ("is Code graph usable for THIS folder"); its single action is a declarative folder-actions-menu
 * item (sidebar) or ONE sibling icon button OUTSIDE the pill's `role="button"` root (card — a worktree card has no
 * folder menu). The row carries BOTH axes via `deriveRowState`: a host-global `not-installed` outranks the folder's own
 * index state, and its action only NAVIGATES to the global settings page — the install action itself never lives on a
 * folder surface. Accent `teal`, glyph `mdiGraphOutline`, action glyph `mdiSync`.
 *
 * Every state is a WORD (never colour alone); the card button's accessible name tracks the state and also lives on a
 * wrapping span's `title` because a disabled button swallows the mouse events a tooltip needs.
 *
 * The "set up" hint (an unconfigured project, `hasConfig === false`) is a SEPARATE control next to the pill — never inside
 * it (the pill root is a button) — and opens the wizard at `/folder/:cwd/codegraph?setup=1`. `busy` / `owned` (another
 * CodeGraph process holds the index) are worded states carrying the holder's pid.
 *
 * See change: add-codegraph-code-plane (task 5.5; ui-plan surfaces 2–3); codegraph-project-config-wizard (task 3.2).
 */
import { SlotPill, useFolderMenuItem, useT } from "@blackbelt-technology/dashboard-plugin-runtime";
import type { FolderDescriptor, SlotPlacement } from "@blackbelt-technology/pi-dashboard-shared/dashboard-plugin/slot-props.js";
import { mdiGraphOutline, mdiSync } from "@mdi/js";
import { Icon } from "@mdi/react";
import type React from "react";
import { useCallback, useMemo } from "react";
import { useLocation } from "wouter";
import type { CodegraphStatus } from "../shared/codegraph-plugin-types.js";
import { CODEGRAPH_SETTINGS_PATH, codegraphFolderUrl, codegraphSetupUrl } from "./codegraph-api.js";
import { actionFor, deriveRowState, type FolderAction, type RowState, showSetupHint } from "./row-state.js";
import { useCodegraphBinary } from "./useCodegraphBinary.js";
import { useCodegraphStats } from "./useCodegraphStats.js";

type T = ReturnType<typeof useT>;

const UNIT = "text-[11px] font-semibold text-[var(--text-secondary)]";

/** Label of the ONE action, by kind (the accessible name tracks the state). */
function actionLabel(a: FolderAction, t: T): string {
  if (a.kind === "settings") return t("actionInstallInSettings", undefined, "Install CodeGraph in Settings");
  switch (a.label) {
    case "buildIndex":
      return t("actionBuildIndex", undefined, "Build index");
    case "syncNow":
      return t("actionSyncNow", undefined, "Sync now");
    case "forceReindex":
      return t("actionForceReindex", undefined, "Force reindex");
    case "retry":
      return t("actionRetry", undefined, "Retry");
    case "indexing":
      return t("labelIndexingShort", undefined, "indexing…");
    case "folderMissing":
      return t("folderMissingAction", undefined, "Folder missing");
    default:
      return t("labelLoadingShort", undefined, "loading…");
  }
}

function StateWord({ children }: { children: React.ReactNode }): React.ReactElement {
  return <span className={`min-w-0 truncate ${UNIT}`}>{children}</span>;
}

function Cells({ state, symbols, files, pending, pid, t }: { state: RowState; symbols: number; files: number; pending: number; pid: number | undefined; t: T }): React.ReactElement {
  switch (state) {
    case "busy":
    case "owned":
      return (
        <>
          <StateWord>{state === "busy" ? t("labelBusyShort", undefined, "busy") : t("labelOwnedShort", undefined, "other process")}</StateWord>
          {pid !== undefined && <span className={`shrink-0 tabular-nums ${UNIT}`}>pid {pid}</span>}
        </>
      );
    case "loading":
      return <StateWord>{t("labelLoadingShort", undefined, "loading…")}</StateWord>;
    case "denied":
      return <StateWord>{t("labelNotAllowedShort", undefined, "not allowed")}</StateWord>;
    case "not-installed":
      return <StateWord>{t("labelNotInstalledShort", undefined, "not installed")}</StateWord>;
    case "missing":
      return <StateWord>{t("labelFolderMissingShort", undefined, "folder missing")}</StateWord>;
    case "not-indexed":
      return <StateWord>{t("labelNotIndexedShort", undefined, "not indexed")}</StateWord>;
    case "error":
      return (
        <span className="inline-flex items-center min-w-0 whitespace-nowrap rounded-full border px-1.5 py-px text-[11px] font-semibold border-[var(--severity-error-border)] bg-[var(--severity-error-bg)] text-[var(--severity-error-fg)]">
          <span className="min-w-0 truncate">{t("labelIndexFailedShort", undefined, "index failed")}</span>
        </span>
      );
    case "indexing":
      return (
        <>
          <StateWord>{t("labelIndexingShort", undefined, "indexing…")}</StateWord>
          <span className={`inline-flex items-baseline gap-1 min-w-0 ${UNIT}`}>
            <span className="shrink-0 tabular-nums">{files.toLocaleString()}</span>
            <span className="min-w-0 truncate">{t("labelFiles", undefined, "files")}</span>
          </span>
        </>
      );
    default: {
      const staleLabel = t("labelStale", { count: pending }, `${pending} stale`);
      return (
        <>
          <span data-testid="folder-codegraph-symbols" className="shrink-0 tabular-nums">
            {symbols.toLocaleString()}
          </span>
          <span className={`min-w-0 truncate ${UNIT}`}>{t("labelSymbols", undefined, "symbols")}</span>
          {state === "stale" && (
            <span
              className="inline-flex items-center shrink-0 gap-0.5 whitespace-nowrap rounded-full border px-1.5 py-px text-[11px] font-semibold border-[var(--severity-warning-border)] bg-[var(--severity-warning-bg)] text-[var(--severity-warning-fg)]"
              data-testid="folder-codegraph-stale"
              title={staleLabel}
            >
              <span aria-hidden="true">⚠ {pending}</span>
              <span className="sr-only">{staleLabel}</span>
            </span>
          )}
        </>
      );
    }
  }
}

function pillTitle(state: RowState, symbols: number, pending: number, failure: CodegraphStatus["lastFailure"], t: T): string {
  switch (state) {
    case "busy":
      return t("titleBusy", undefined, "Another CodeGraph process is writing the index — open Code graph");
    case "owned":
      return t("titleOwned", undefined, "Another CodeGraph process owns the index — open Code graph");
    case "not-installed":
      return t("titleNotInstalled", undefined, "CodeGraph is not installed on this host — open Code graph to see how");
    case "not-indexed":
      return t("titleNotIndexed", undefined, "Not indexed — open Code graph to build the index");
    case "indexing":
      return t("titleIndexing", undefined, "Indexing… — open Code graph");
    case "error":
      return failure?.code ? t("titleErrorCause", { cause: [failure.op, failure.code].filter(Boolean).join(" ") }, `Index failed (${[failure.op, failure.code].filter(Boolean).join(" ")}) — open Code graph`) : t("titleError", undefined, "Index failed — open Code graph");
    case "denied":
      return t("titleDenied", undefined, "Folder not admitted — pin it to enable Code graph");
    case "missing":
      return t("folderMissingAction", undefined, "Folder missing");
    case "stale":
      return t("titleStale", { symbols, pending }, `${symbols.toLocaleString()} symbols · ${pending} stale — open Code graph`);
    case "fresh":
      return t("titleFresh", { symbols }, `${symbols.toLocaleString()} symbols — open Code graph`);
    default:
      return t("labelLoadingShort", undefined, "loading…");
  }
}

export function CodegraphFolderSection({ folder, placement = "sidebar" }: { folder: FolderDescriptor; placement?: SlotPlacement }): React.ReactElement | null {
  const t = useT();
  const cwd = folder?.cwd;
  const [, navigate] = useLocation();
  const bin = useCodegraphBinary();
  const { status, denied, error, acting, run } = useCodegraphStats(cwd);

  const state = deriveRowState({ binary: bin.binary, binaryError: bin.error, status, denied, statusError: error });
  const action = actionFor(state, status);
  const label = actionLabel(action, t);
  const disabled = action.kind === "none" || acting;
  const symbols = status?.index?.nodeCount ?? 0;
  const files = status?.index?.fileCount ?? 0;
  const pending = status?.index?.pendingTotal ?? 0;
  const hint = showSetupHint(state, status);

  const runAction = useCallback(() => {
    if (disabled) return;
    if (action.kind === "settings") navigate(CODEGRAPH_SETTINGS_PATH);
    else if (action.kind === "job") run(action.job);
  }, [disabled, action, navigate, run]);

  // The worktree-card placement is scoped to the worktree cwd, which has no folder actions menu.
  const menuScope = placement === "card" ? null : cwd;
  useFolderMenuItem(
    menuScope,
    useMemo(
      () => ({
        id: "codegraph-sync",
        group: "maintenance" as const,
        label,
        icon: mdiSync,
        badge: state === "stale" ? t("labelStale", { count: pending }, `${pending} stale`) : undefined,
        disabled,
        tone: action.kind === "job" ? ("caution" as const) : undefined,
        onSelect: runAction,
      }),
      [label, state, pending, disabled, action.kind, runAction, t],
    ),
  );

  if (!cwd) return null;

  return (
    <div
      data-testid="folder-codegraph-section"
      data-state={state}
      onClick={(e) => e.stopPropagation()}
      className={placement === "card" || hint ? "flex items-center gap-1.5 min-w-0 [&>[role=button]]:flex-1 [&>[role=button]]:min-w-0" : "min-w-0"}
    >
      <SlotPill
        surface={placement === "card" ? "flat" : "raised"}
        glyph={mdiGraphOutline}
        accent="teal"
        label={t("labelCodegraphShort", undefined, "Code graph")}
        activateTestId="folder-codegraph-open"
        activateTitle={pillTitle(state, symbols, pending, status?.lastFailure, t)}
        onActivate={() => navigate(codegraphFolderUrl(cwd))}
      >
        <span data-testid="folder-codegraph-count" className="flex items-baseline gap-1.5 min-w-0">
          <Cells state={state} symbols={symbols} files={files} pending={pending} pid={status?.lockHolder?.pid} t={t} />
        </span>
      </SlotPill>
      {hint && (
        // A sibling of the pill, never inside it: the pill root is a role=button.
        <button
          type="button"
          data-testid="folder-codegraph-setup-hint"
          title={t("hintSetupTitle", undefined, "Choose what the code graph indexes")}
          aria-label={t("hintSetupAria", undefined, "Set up Code graph")}
          onClick={(e) => {
            e.stopPropagation();
            navigate(codegraphSetupUrl(cwd));
          }}
          className="focus-ring shrink-0 inline-flex items-center rounded-full border px-2 h-11 sm:h-6 text-[11px] font-semibold whitespace-nowrap cursor-pointer border-[var(--severity-info-border)] bg-[var(--severity-info-bg)] text-[var(--severity-info-fg)] hover:brightness-95"
        >
          {t("hintSetup", undefined, "Set up")}
        </button>
      )}
      {placement === "card" && (
        // The wrapper carries the tooltip: a disabled <button> swallows mouse events.
        <span title={label} className="shrink-0 flex items-center">
          <button
            type="button"
            data-testid="folder-codegraph-card-action"
            aria-label={label}
            disabled={disabled}
            onClick={(e) => {
              e.stopPropagation();
              runAction();
            }}
            className="focus-ring shrink-0 h-11 w-11 sm:h-8 sm:w-8 rounded-md flex items-center justify-center border border-[var(--border-secondary)] bg-[var(--bg-tertiary)] text-[var(--text-primary)] hover:bg-[var(--bg-hover)] disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
          >
            <Icon path={mdiSync} size={0.7} />
          </button>
        </span>
      )}
    </div>
  );
}
