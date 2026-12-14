/**
 * Per-folder "Pipeline config untrusted · Review & trust" line for the OpenSpec settings Folders
 * list (change: dashboard-grant-pipeline-trust, task 4.2, design D7, mock 2026-12-10-pipeline-trust).
 *
 * Reads `GET /api/pipeline-trust/status?cwd=` and offers the line only for a valid config that is
 * not trusted; every other folder (and a refused or failed read) shows nothing. "Review &
 * trust" asks the server to open a request over the operator socket (`pipeline_trust_open`); the
 * dialog itself is the app-wide `PipelineTrustHost`. The status is refetched whenever any
 * `pipeline_trust_state` `approved` arrives, so the line disappears once trust lands.
 *
 * Render prop: the caller places the pill (next to the folder name), the button (before the
 * switch) and the refusal notice (under the path) in its own row layout.
 */
import { SettingsStatusPill } from "@blackbelt-technology/dashboard-plugin-runtime";
import { mdiAlertCircle } from "@mdi/js";
import { type ReactNode, useEffect, useState, useSyncExternalStore } from "react";
import { t as i18nT } from "../../lib/i18n/i18n.js";
import {
  fetchPipelineTrustStatus,
  PIPELINE_TRUST_GRANT_COMMAND,
  type PipelineTrustStatus,
} from "../../lib/pipeline-trust/pipeline-trust-api.js";
import { type PipelineTrustStore, pipelineTrustStore } from "../../lib/pipeline-trust/pipeline-trust-store.js";
import { logRejection } from "../../lib/report-error.js";
import { BTN } from "../settings/kit/index.js";

export interface PipelineTrustFolderParts {
  /** "Pipeline config untrusted" status pill, or `null`. */
  pill: ReactNode;
  /** "Review & trust" button, or `null`. */
  review: ReactNode;
  /** Why the last "Review & trust" was refused, or `null`. */
  notice: ReactNode;
}

export interface PipelineTrustFolderStatusProps {
  cwd: string;
  store?: PipelineTrustStore;
  children(parts: PipelineTrustFolderParts): ReactNode;
}

export function PipelineTrustFolderStatus({ cwd, store = pipelineTrustStore, children }: PipelineTrustFolderStatusProps) {
  const { approvedTick, openRefusals } = useSyncExternalStore(store.subscribe, store.getSnapshot);
  const [status, setStatus] = useState<PipelineTrustStatus | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const refusal = openId === null ? undefined : openRefusals[openId];
  // An open refused as `already_trusted` means this row is stale: refetch.
  const stale = refusal === "already_trusted";

  // biome-ignore lint/correctness/useExhaustiveDependencies: approvedTick / stale are refetch triggers, not inputs
  useEffect(() => {
    const ctl = new AbortController();
    fetchPipelineTrustStatus(cwd, ctl.signal).then(
      (s) => {
        if (!ctl.signal.aborted) setStatus(s);
      },
      (err: unknown) => {
        if (ctl.signal.aborted) return;
        setStatus(null);
        logRejection("PipelineTrustFolderStatus.fetch")(err);
      },
    );
    return () => ctl.abort();
  }, [cwd, approvedTick, stale]);

  const untrusted = status?.hasConfig === true && status.valid && !status.trusted;
  if (!untrusted) return <>{children({ pill: null, review: null, notice: null })}</>;

  return (
    <>
      {children({
        pill: (
          <SettingsStatusPill tone="warning" icon={mdiAlertCircle} testId={`pipeline-untrusted-${cwd}`}>
            {i18nT("pipelineTrust.untrusted", undefined, "Pipeline config untrusted")}
          </SettingsStatusPill>
        ),
        review: (
          <button
            type="button"
            className={BTN}
            data-testid={`pipeline-review-${cwd}`}
            onClick={() => setOpenId(store.open(cwd))}
          >
            {i18nT("pipelineTrust.review", undefined, "Review & trust")}
          </button>
        ),
        notice:
          refusal !== undefined && !stale ? (
            <span
              role="status"
              data-testid={`pipeline-trust-open-refused-${cwd}`}
              className="block text-[12px] text-[var(--severity-error-fg)]"
            >
              {i18nT(
                "pipelineTrust.openRefused",
                { command: PIPELINE_TRUST_GRANT_COMMAND },
                "Could not open the review. Try again, or run {command} in a terminal.",
              )}
            </span>
          ) : null,
      })}
    </>
  );
}
