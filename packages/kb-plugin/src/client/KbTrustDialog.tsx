/**
 * KbTrustDialog — consent before a remote KB source may be fetched. Opened when
 * a remote source is added, and from a saved row that is not trusted yet.
 *
 * States the facts that matter: what is fetched, that agents will be able to
 * read it, and that trust applies in every folder on this machine. It shows no
 * cache path and no SSRF line (the guard runs at connect time).
 *
 * Tokens only (no palette class). See change: improve-kb-settings-sources-and-search (design D4);
 * redesign-kb-folder-page-and-stale-resolver.
 */
import { SettingsNotice, useT, useUiPrimitive } from "@blackbelt-technology/dashboard-plugin-runtime";
import { UI_PRIMITIVE_KEYS } from "@blackbelt-technology/pi-dashboard-shared/dashboard-plugin/ui-primitives.js";
import type React from "react";
import type { SourceConfig } from "../shared/kb-plugin-types.js";

export interface KbTrustDialogProps {
  spec: SourceConfig;
  /** `existing` = the row is already saved; only trusting is offered, not "add without". */
  mode: "add" | "existing";
  busy?: boolean;
  error?: string | null;
  onTrust: () => void;
  /** Only called in `add` mode. */
  onAddWithoutTrust: () => void;
  onCancel: () => void;
}

const btn = "focus-ring min-h-11 sm:min-h-8 text-[12px] px-3 py-1.5 rounded-md border disabled:opacity-40 disabled:cursor-not-allowed";
const BTN_SECONDARY = `${btn} border-[var(--border-secondary)] bg-[var(--bg-tertiary)] text-[var(--text-primary)] hover:bg-[var(--bg-hover)]`;
const BTN_PRIMARY = `${btn} font-semibold border-transparent bg-[var(--accent-solid)] text-white hover:brightness-110`;

export function KbTrustDialog({ spec, mode, busy, error, onTrust, onAddWithoutTrust, onCancel }: KbTrustDialogProps): React.ReactElement {
  const t = useT();
  const Dialog = useUiPrimitive(UI_PRIMITIVE_KEYS.dialog);
  const row = (label: string, value: string | undefined): React.ReactNode =>
    value ? (
      <div className="flex gap-2 text-[12px]">
        <span className="w-16 shrink-0 text-[var(--text-secondary)]">{label}</span>
        <code className="font-mono text-[var(--text-primary)] break-all">{value}</code>
      </div>
    ) : null;

  return (
    <Dialog open onClose={onCancel} title={t("trustTitle", undefined, "Trust this remote source?")} size="md" testId="kb-trust-dialog">
      <div className="flex flex-col gap-2 text-[12px] text-[var(--text-secondary)]">
        {row(t("trustKind", undefined, "Kind"), spec.kind)}
        {row(t("trustRef", undefined, "Ref"), spec.ref)}
        {row(t("trustPin", undefined, "Pin"), spec.pin)}
        {row(t("trustSubdir", undefined, "Subdir"), spec.subdir)}
        <p data-testid="kb-trust-agent-warning">
          {t("trustAgentWarning", undefined, "Its markdown is indexed and becomes searchable by your agents. Only trust sources you control or have reviewed.")}
        </p>
        <p data-testid="kb-trust-global-note" className="text-[var(--text-secondary)]">
          {t("trustGlobalNote", undefined, "Trust applies in every folder on this machine; revoke it under Access.")}
        </p>
        {error && (
          <SettingsNotice tone="error" role="alert" testId="kb-trust-error">
            {error}
          </SettingsNotice>
        )}
        <div className="flex justify-end gap-2 mt-2">
          <button type="button" className={BTN_SECONDARY} onClick={onCancel} data-testid="kb-trust-cancel">
            {t("cancel", undefined, "Cancel")}
          </button>
          {mode === "add" && (
            <button type="button" className={BTN_SECONDARY} onClick={onAddWithoutTrust} disabled={busy} data-testid="kb-trust-add-untrusted">
              {t("addWithoutTrusting", undefined, "Add without trusting")}
            </button>
          )}
          <button type="button" className={BTN_PRIMARY} onClick={onTrust} disabled={busy} data-testid="kb-trust-confirm">
            {mode === "add" ? t("trustAndAdd", undefined, "Trust & add") : t("trustConfirm", undefined, "Trust")}
          </button>
        </div>
      </div>
    </Dialog>
  );
}
