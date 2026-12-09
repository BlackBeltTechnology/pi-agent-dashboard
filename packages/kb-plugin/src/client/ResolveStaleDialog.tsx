/**
 * ResolveStaleDialog — the confirm before ANY stale-row resolver session spawns (`ui:dialog`,
 * `kb-resolve-dialog`). It fetches `GET /api/kb/stale-summary` on open, states the plan (rows, model,
 * parallelism, "nothing is committed") and only **Start session** (`kb-resolve-start`) sends
 * `POST /api/kb/resolve-stale`. Cancel has initial focus; Escape closes.
 *
 * Start is disabled, with the reason shown, while the summary loads or failed, no fast role resolves, there is
 * nothing checkable (`withDiff === 0`), the subagents extension is missing (`false`; `null` only warns) or the
 * shell is offline. A `409` (or a summary that reports a running resolver) shows "Already running" with
 * Open session. After a successful start the dialog closes, does NOT navigate, and hands the wait for the
 * session id to the module-level tracker (`kb-resolver-tracker.ts`).
 *
 * Mounted only while open (the opener renders `{open && <ResolveStaleDialog/>}`), so closing resets it and an
 * unopened card needs no `ui:dialog` provider.
 *
 * Tokens only: every severity foreground sits on its severity background (`SettingsNotice`), links use `--link`.
 *
 * See change: redesign-kb-folder-page-and-stale-resolver (design D4, D7).
 */
import {
  RoleRef,
  SettingsFacts,
  SettingsNotice,
  useShellConnectionStatus,
  useShellToast,
  useT,
  useUiPrimitive,
} from "@blackbelt-technology/dashboard-plugin-runtime";
import { UI_PRIMITIVE_KEYS } from "@blackbelt-technology/pi-dashboard-shared/dashboard-plugin/ui-primitives.js";
import { mdiAlertOutline } from "@mdi/js";
import type React from "react";
import { useCallback, useEffect, useState } from "react";
import { Link, useLocation } from "wouter";
import type { KbStaleSummary } from "../shared/kb-plugin-types.js";
import { fetchStaleSummary, startResolveStale } from "./kb-api.js";
import { sessionHref, trackResolverStart } from "./kb-resolver-tracker.js";
import { getKbStatsStore } from "./kb-stats-store.js";

/** Rows one run checks at most (design D4/D6). */
const PER_RUN_CAP = 50;
/** Parallel judges at most (design D4). */
const PARALLEL_CAP = 8;

/** Effective parallelism: `0` = the extension's "unlimited", else the smaller of the cap and its limit. */
export function effectiveLimit(subagentLimit: number): number {
  return subagentLimit === 0 ? PARALLEL_CAP : Math.min(PARALLEL_CAP, subagentLimit);
}

type SummaryState = { kind: "loading" } | { kind: "failed"; message: string } | { kind: "ready"; summary: KbStaleSummary };

const LINK = "underline text-[var(--link)] hover:brightness-110 focus-ring rounded";
/** A link inside a warning notice takes the notice's own severity foreground: `--link` on `--severity-warning-bg` is
 *  below 4.5:1 in base-light and nord-dark (test-plan #F15). */
const NOTICE_LINK = "underline font-semibold text-[var(--severity-warning-fg)] hover:brightness-110 focus-ring rounded";

export interface ResolveStaleDialogProps {
  cwd: string;
  onClose: () => void;
  /** Stale count the opener already shows — the title until the summary answers. */
  staleHint?: number;
}

// biome-ignore lint/complexity/noExcessiveCognitiveComplexity: the confirm mirrors the spec'd state partition (summary loading/failed/ready × disabled reasons × running) — splitting it would scatter that mapping. See change: redesign-kb-folder-page-and-stale-resolver.
export function ResolveStaleDialog({ cwd, onClose, staleHint }: ResolveStaleDialogProps): React.ReactElement {
  const t = useT();
  const Dialog = useUiPrimitive(UI_PRIMITIVE_KEYS.dialog);
  const toast = useShellToast();
  const [, navigate] = useLocation();
  const connected = useShellConnectionStatus() === "connected";
  const [summary, setSummary] = useState<SummaryState>({ kind: "loading" });
  const [nonce, setNonce] = useState(0);
  const [starting, setStarting] = useState(false);
  const [startError, setStartError] = useState<string | null>(null);
  const [runningSession, setRunningSession] = useState<{ sessionId?: string } | null>(null);

  // biome-ignore lint/correctness/useExhaustiveDependencies: `nonce` is the Retry trigger — it re-runs the fetch without being read inside
  useEffect(() => {
    const ac = new AbortController();
    setSummary({ kind: "loading" });
    setStartError(null);
    setRunningSession(null);
    fetchStaleSummary(cwd, ac.signal)
      .then((s) => {
        if (ac.signal.aborted) return;
        setSummary({ kind: "ready", summary: s });
        if (s.running) setRunningSession(s.running);
      })
      .catch((e) => {
        if (ac.signal.aborted) return;
        setSummary({ kind: "failed", message: e instanceof Error ? e.message : String(e) });
      });
    return () => ac.abort();
  }, [cwd, nonce]);

  const ready = summary.kind === "ready" ? summary.summary : null;
  const checkable = ready ? Math.min(ready.withDiff, PER_RUN_CAP) : 0;
  const nothing = ready !== null && ready.withDiff === 0;
  const noFast = ready !== null && ready.fastModel === null;
  const noSubagents = ready?.subagentsInstalled === false;
  const blocked =
    ready === null || nothing || noFast || noSubagents || !connected || runningSession !== null || starting;

  const openSession = useCallback(
    (sessionId: string) => {
      onClose();
      navigate(sessionHref(sessionId));
    },
    [onClose, navigate],
  );

  const start = useCallback(async () => {
    if (blocked) return;
    setStarting(true);
    setStartError(null);
    try {
      const res = await startResolveStale(cwd);
      onClose();
      getKbStatsStore(cwd).refetch(); // the card / page show "Starting…" right away
      trackResolverStart({
        cwd,
        name: res.name,
        toast,
        navigate,
        texts: {
          started: t("resolveStartedToast", { name: res.name }, `Started "${res.name}"`),
          startedLater: t(
            "resolveStartedLater",
            { name: res.name },
            `Started "${res.name}" - it will appear in the folder's sessions`,
          ),
          open: t("resolveOpen", undefined, "Open"),
        },
      });
    } catch (e) {
      if ((e as { code?: string }).code === "resolver_running") {
        setRunningSession({ sessionId: (e as { sessionId?: string }).sessionId });
        getKbStatsStore(cwd).refetch();
      } else {
        setStartError(e instanceof Error ? e.message : String(e));
      }
    } finally {
      setStarting(false);
    }
  }, [blocked, cwd, onClose, toast, navigate, t]);

  const folder = cwd.split("/").filter(Boolean).pop() || cwd;
  const total = ready?.stale ?? staleHint ?? 0;
  const limit = ready ? effectiveLimit(ready.subagentLimit) : PARALLEL_CAP;
  const lowLimit = ready !== null && ready.subagentLimit > 0 && ready.subagentLimit < PARALLEL_CAP;

  const rowsFact = ready ? (
    <>
      <span className="tabular-nums">{checkable}</span> {t("resolveInFiles", { count: ready.agentsFiles }, `in ${ready.agentsFiles} AGENTS.md files`)}
      {ready.withDiff > PER_RUN_CAP && (
        <div data-testid="kb-resolve-more" className="text-[var(--text-secondary)]">
          {t("resolveMore", { count: ready.withDiff - PER_RUN_CAP }, `${ready.withDiff - PER_RUN_CAP} more - run again`)}
        </div>
      )}
      {ready.noBaseline > 0 && (
        <div className="mt-1">
          <SettingsNotice tone="warning" testId="kb-resolve-no-baseline">
            {t(
              "resolveNoBaseline",
              { count: ready.noBaseline },
              `${ready.noBaseline} without a recorded version - left stale for you to check`,
            )}
          </SettingsNotice>
        </div>
      )}
    </>
  ) : (
    <span data-testid="kb-resolve-counting">{t("resolveCounting", undefined, "Counting…")}</span>
  );

  const modelFact = noFast ? (
    <SettingsNotice tone="warning" testId="kb-resolve-no-fast">
      {t("resolveNoFast", undefined, "No fast model set.")}{" "}
      <Link href="/settings/default-model" onClick={onClose} className={NOTICE_LINK}>
        {t("resolveNoFastLink", undefined, "Set it in Default model & roles")}
      </Link>
    </SettingsNotice>
  ) : (
    <RoleRef role="fast" model={ready?.fastModel ?? undefined} resolving={ready === null} testIds={{ model: "kb-resolve-model" }} />
  );

  const parallelFact = (
    <span data-testid="kb-resolve-parallel">
      <span data-testid="kb-resolve-parallel-count" className="tabular-nums">{limit}</span>{" "}
      {limit === 1
        ? t("resolveParallelOne", undefined, "agent at a time, read-only")
        : t("resolveParallelMany", undefined, "agents at a time, read-only")}
      {lowLimit && (
        <>
          {" "}
          {t("resolveYourLimit", undefined, "(your subagent limit)")}{" "}
          <Link href="/settings/plugins/subagents" onClick={onClose} className={LINK} data-testid="kb-resolve-low-limit">
            {t("resolveRaiseLimit", undefined, "Raise the limit in Subagent settings")}
          </Link>
        </>
      )}
    </span>
  );

  return (
    <Dialog
      open
      onClose={onClose}
      title={t("resolveTitle", { count: total }, `Resolve ${total} stale rows?`)}
      icon={mdiAlertOutline}
      size="md"
      testId="kb-resolve-dialog"
    >
      <div className="flex flex-col gap-3 text-[13px]" data-testid="kb-resolve-body">
        <p className="text-[var(--text-secondary)]">
          {t("resolveIntroBefore", undefined, "A new session starts in")}{" "}
          <span className="font-semibold text-[var(--text-primary)]">{folder}</span>{" "}
          {t(
            "resolveIntroAfter",
            undefined,
            "and checks each row against the change to its file. Rows that no longer match are rewritten; rows it can confirm or rewrite are marked current. Nothing is committed.",
          )}
        </p>
        <div className="rounded-lg border border-[var(--border-secondary)] bg-[var(--bg-tertiary)] px-3 py-2">
          <SettingsFacts
            testId="kb-resolve-facts"
            rows={[
              [t("resolveRowsToCheck", undefined, "Rows to check"), rowsFact],
              [t("resolveModel", undefined, "Model"), modelFact],
              [t("resolveInParallel", undefined, "In parallel"), parallelFact],
              [
                t("resolveAfterwards", undefined, "Afterwards"),
                t("resolveAfterwardsText", undefined, "Review the AGENTS.md diff in the session, commit it yourself"),
              ],
            ]}
          />
        </div>
        {summary.kind === "failed" && (
          <SettingsNotice
            tone="error"
            role="alert"
            testId="kb-resolve-failed"
            onRetry={() => setNonce((n) => n + 1)}
            retryLabel={t("retry", undefined, "Retry")}
          >
            {t("resolveFailed", { message: summary.message }, `Could not count the stale rows: ${summary.message}`)}
          </SettingsNotice>
        )}
        {nothing && (
          <SettingsNotice tone="info" testId="kb-resolve-nothing">
            {t("resolveNothing", undefined, "No row has a recorded version, so there is nothing to check automatically.")}
          </SettingsNotice>
        )}
        {noSubagents && (
          <SettingsNotice tone="warning" testId="kb-resolve-no-subagents">
            {t(
              "resolveNoSubagents",
              undefined,
              "Needs the pi-dashboard-subagents extension to run agents in parallel.",
            )}{" "}
            <Link href="/settings/add-ons" onClick={onClose} className={NOTICE_LINK}>
              {t("resolveOpenAddOns", undefined, "Open Add-ons")}
            </Link>
          </SettingsNotice>
        )}
        {ready?.subagentsInstalled === null && (
          <SettingsNotice tone="warning" testId="kb-resolve-subagents-unknown">
            {t(
              "resolveSubagentsUnknown",
              undefined,
              "Could not check for the pi-dashboard-subagents extension. The session may not be able to run agents in parallel.",
            )}
          </SettingsNotice>
        )}
        {!connected && (
          <SettingsNotice tone="error" role="alert" testId="kb-resolve-offline">
            {t("resolveOffline", undefined, "Not connected to the dashboard server. Reconnect to start a session.")}
          </SettingsNotice>
        )}
        {runningSession && (
          <SettingsNotice
            tone="info"
            testId="kb-resolve-already-running"
            actions={
              runningSession.sessionId ? (
                <button
                  type="button"
                  data-testid="kb-resolve-open-session"
                  onClick={() => openSession(runningSession.sessionId as string)}
                  className="focus-ring inline-flex min-h-[32px] items-center rounded-md border border-[var(--border-secondary)] bg-[var(--bg-tertiary)] px-2 text-[12px] font-semibold text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
                >
                  {t("resolveOpenSession", undefined, "Open session")}
                </button>
              ) : undefined
            }
          >
            {t("resolveAlreadyRunning", undefined, "Already running")}
          </SettingsNotice>
        )}
        {startError && (
          <SettingsNotice tone="error" role="alert" testId="kb-resolve-start-error">
            {startError}
          </SettingsNotice>
        )}
      </div>
      <Dialog.Footer>
        <Dialog.Cancel onClick={onClose} autoFocus testId="kb-resolve-cancel">
          {t("cancel", undefined, "Cancel")}
        </Dialog.Cancel>
        <Dialog.Action onClick={() => void start()} disabled={blocked} testId="kb-resolve-start">
          {starting ? t("resolveStarting", undefined, "Starting…") : t("resolveStart", undefined, "Start session")}
        </Dialog.Action>
      </Dialog.Footer>
    </Dialog>
  );
}
