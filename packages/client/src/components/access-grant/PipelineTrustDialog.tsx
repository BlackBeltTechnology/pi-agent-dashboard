/**
 * Pipeline-trust approval dialog (change: dashboard-grant-pipeline-trust, tasks 4.1, 4.3-4.5;
 * design D3/D5, mock 2026-12-10-pipeline-trust).
 *
 * `Dialog` in flush mode (size `lg`), like `ProvisionPromptDialog`: fixed title, ONE focusable
 * scroll region for the facts and every trusted line, the phrase input and the answers pinned
 * below it. Initial focus lands on the built-in close, never on an answer.
 *
 * Rules enforced here:
 *   - Every value is the server's disk-derived text, rendered as React text only; long lines wrap.
 *   - Trust stays disabled until the typed phrase is exactly `trust <first 8 hex of the hash>`.
 *   - Deny, Escape, the backdrop and the close button all deny.
 *   - While the desktop app is the approver (`nativeOnly`, or a `native_only` reply) there is no
 *     input and no Trust; closing then hides the dialog only, because denying would kill the
 *     request the desktop app is about to decide.
 *   - A refused approval (`hash_mismatch`, `expired`, `native_only`, anything else) names why and
 *     what to do; only a refused `phrase` keeps the input for another try.
 */
import { SettingsCopyButton, SettingsFacts, SettingsNotice } from "@blackbelt-technology/dashboard-plugin-runtime";
import { Dialog } from "@blackbelt-technology/pi-dashboard-client-utils/Dialog";
import type {
  PipelineTrustCode,
  PipelineTrustRequestMessage,
} from "@blackbelt-technology/pi-dashboard-shared/browser-protocol.js";
import { mdiShieldAlertOutline } from "@mdi/js";
import { Icon } from "@mdi/react";
import { useState } from "react";
import { t as i18nT } from "../../lib/i18n/i18n.js";
import { PIPELINE_TRUST_GRANT_COMMAND } from "../../lib/pipeline-trust/pipeline-trust-api.js";

const CODE = "font-mono text-[12px] break-all text-[var(--text-primary)]";

export interface PipelineTrustDialogProps {
  request: PipelineTrustRequestMessage;
  /** Other requests waiting behind this one. */
  queued: number;
  /** The server's refusal of the last answer, if any. */
  refusal?: PipelineTrustCode;
  /** The operator's answer; a denial carries an empty phrase. */
  onAnswer(decision: "approve" | "deny", phrase: string): void;
  /** Hide this dialog without answering (desktop-app and expired states). */
  onDismiss(): void;
}

export function PipelineTrustDialog({ request, queued, refusal, onAnswer, onDismiss }: PipelineTrustDialogProps) {
  const [typed, setTyped] = useState("");
  const phrase = `trust ${request.commandsHash.slice(0, 8)}`;
  const code = request.nativeOnly ? "native_only" : refusal;
  const locked = code !== undefined && code !== "phrase";
  const answerless = code === "native_only" || code === "expired";
  const title = i18nT("pipelineTrust.title", undefined, "Trust pipeline commands?");
  const close = () => (answerless ? onDismiss() : onAnswer("deny", ""));

  return (
    <Dialog open onClose={close} ariaLabel={title} size="lg" flush showClose testId="pipeline-trust-dialog">
      <div className="flex items-center gap-3 px-5 pt-5 pr-14 shrink-0">
        <div className="shrink-0 flex items-center justify-center w-9 h-9 rounded-md border border-[var(--severity-warning-border)] bg-[var(--severity-warning-bg)] text-[var(--severity-warning-fg)]">
          <Icon path={mdiShieldAlertOutline} size={0.85} aria-hidden="true" />
        </div>
        <h3 className="text-lg font-semibold text-[var(--text-primary)]">{title}</h3>
      </div>

      <div
        tabIndex={0}
        role="region"
        aria-label={i18nT("pipelineTrust.bodyLabel", undefined, "Request details")}
        data-testid="pipeline-trust-body"
        className="flex-1 min-h-0 overflow-y-auto px-5 py-3 space-y-3 focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[var(--focus-ring)]"
      >
        {queued > 0 && (
          <span data-testid="pipeline-trust-queued" className="block text-xs text-[var(--text-tertiary)]">
            {i18nT("pipelineTrust.queued", { count: queued }, "{count} more waiting")}
          </span>
        )}
        <SettingsFacts
          testId="pipeline-trust-facts"
          rows={[
            [
              i18nT("pipelineTrust.project", undefined, "Project"),
              <span key="p" data-testid="pipeline-trust-project" className={CODE}>
                {request.projectRoot}
              </span>,
            ],
            [
              i18nT("pipelineTrust.hash", undefined, "Config hash"),
              <span key="h" data-testid="pipeline-trust-hash" className={CODE}>
                {request.commandsHash}
              </span>,
            ],
          ]}
        />
        <p className="text-[13px] text-[var(--text-secondary)]">
          {i18nT(
            "pipelineTrust.intro",
            undefined,
            "Trusting lets the openspec pipeline run these commands on this machine, as you. The dashboard read the list from the project's pipeline config file.",
          )}
        </p>
        <div>
          <span className="mb-1 block text-xs text-[var(--text-tertiary)]">
            {i18nT("pipelineTrust.lineCount", { count: request.lines.length }, "{count} commands and values")}
          </span>
          <pre
            data-testid="pipeline-trust-lines"
            tabIndex={0}
            className="max-h-[180px] overflow-y-auto whitespace-pre-wrap rounded bg-[var(--bg-tertiary)] px-2 py-1.5 font-mono text-[12px] break-all text-[var(--text-primary)] focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[var(--focus-ring)]"
          >
            {request.lines.join("\n")}
          </pre>
        </div>
      </div>

      <div className="shrink-0 space-y-3 border-t border-[var(--border-secondary)] px-5 pt-3 pb-5">
        {code !== undefined && (
          <div data-testid="pipeline-trust-notice" data-code={code}>
            <PipelineTrustNotice code={code} phrase={phrase} />
          </div>
        )}
        {!locked && (
          <label className="block space-y-1">
            <span className="block text-xs text-[var(--text-tertiary)]">
              {i18nT("pipelineTrust.phraseLabel", { phrase }, "Type {phrase} to confirm")}
            </span>
            <input
              data-testid="pipeline-trust-phrase"
              value={typed}
              onChange={(e) => setTyped(e.target.value)}
              placeholder={phrase}
              autoComplete="off"
              autoCapitalize="off"
              autoCorrect="off"
              spellCheck={false}
              className="focus-ring min-h-[36px] w-full rounded-md border border-[var(--border-secondary)] bg-[var(--bg-tertiary)] px-2 font-mono text-[13px] text-[var(--text-primary)]"
            />
          </label>
        )}
        <div className="flex flex-wrap items-center justify-end gap-2">
          {!locked ? (
            <span className="mr-auto text-xs text-[var(--text-tertiary)]">
              {i18nT("pipelineTrust.footNote", undefined, "Closing denies the request.")}
            </span>
          ) : (
            code !== "native_only" &&
            code !== "expired" && (
              <span className="mr-auto">
                <SettingsCopyButton
                  text={PIPELINE_TRUST_GRANT_COMMAND}
                  label={i18nT("pipelineTrust.copyCommand", undefined, "Copy command")}
                />
              </span>
            )
          )}
          <Dialog.Footer>
            {locked ? (
              <Dialog.Cancel onClick={close} testId="pipeline-trust-close">
                {i18nT("pipelineTrust.close", undefined, "Close")}
              </Dialog.Cancel>
            ) : (
              <>
                <Dialog.Cancel onClick={() => onAnswer("deny", "")} testId="pipeline-trust-deny">
                  {i18nT("pipelineTrust.deny", undefined, "Deny")}
                </Dialog.Cancel>
                <Dialog.Action
                  intent="primary"
                  disabled={typed !== phrase}
                  onClick={() => onAnswer("approve", typed)}
                  testId="pipeline-trust-approve"
                >
                  {i18nT("pipelineTrust.trust", undefined, "Trust")}
                </Dialog.Action>
              </>
            )}
          </Dialog.Footer>
        </div>
      </div>
    </Dialog>
  );
}

/** The refusal copy: what happened (nothing was trusted) and the next step. Never echoes server text. */
export function PipelineTrustNotice({ code, phrase }: { code: PipelineTrustCode; phrase: string }) {
  if (code === "native_only") {
    return (
      <SettingsNotice tone="info">
        {i18nT(
          "pipelineTrust.nativeOnly",
          undefined,
          "Approve in the desktop app. While it runs, only its dialog can trust pipeline commands.",
        )}
      </SettingsNotice>
    );
  }
  if (code === "expired") {
    return (
      <SettingsNotice tone="warning">
        {i18nT(
          "pipelineTrust.expired",
          undefined,
          "This request expired after 10 minutes. Nothing was trusted. The pipeline asks again when it next runs.",
        )}
      </SettingsNotice>
    );
  }
  if (code === "phrase") {
    return (
      <SettingsNotice tone="error">
        {i18nT("pipelineTrust.phraseRefused", { phrase }, "That phrase does not match, so nothing was trusted. Type {phrase} exactly.")}
      </SettingsNotice>
    );
  }
  if (code === "hash_mismatch") {
    return (
      <SettingsNotice tone="error">
        {i18nT(
          "pipelineTrust.hashMismatch",
          { command: PIPELINE_TRUST_GRANT_COMMAND },
          "The config changed or pipeline versions differ, so nothing was trusted. Run {command} in a terminal.",
        )}
      </SettingsNotice>
    );
  }
  return (
    <SettingsNotice tone="error">
      {i18nT(
        "pipelineTrust.refused",
        { command: PIPELINE_TRUST_GRANT_COMMAND },
        "The dashboard could not record the trust, so nothing was trusted. Run {command} in a terminal.",
      )}
    </SettingsNotice>
  );
}
