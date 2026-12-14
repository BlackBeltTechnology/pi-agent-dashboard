/**
 * The Advanced panes of the provider Edit dialog — Endpoint, Models, one
 * model, Edit as JSON, and the read-only reason notice. Presentational and
 * controlled: `ProviderEditDialog` owns the one draft and the Save.
 *
 * See change: add-provider-advanced-settings (D1).
 */

import { TextAreaField, TextField, ToggleField } from "@blackbelt-technology/dashboard-plugin-runtime";
import type { ProviderModelOverride } from "@blackbelt-technology/pi-dashboard-shared/provider-overrides.js";
import { mdiChevronRight } from "@mdi/js";
import { Icon } from "@mdi/react";
import { useState } from "react";
import { t as i18nT } from "../../lib/i18n/i18n.js";

export const PANE_BUTTON =
  "px-3 py-1.5 text-xs rounded bg-[var(--bg-tertiary)] hover:bg-[var(--bg-surface)] text-[var(--text-secondary)] border border-[var(--border-secondary)] disabled:opacity-50";

/**
 * One row that opens a pane: label left, short summary right, chevron. `metaTone: "error"` shows the
 * summary in the error colour (a hidden pane has a problem). See change: merge-provider-env-into-advanced (D2).
 */
export function PaneLink({ label, meta, metaTone, onClick, testId }: { label: string; meta?: string; metaTone?: "error"; onClick: () => void; testId?: string }) {
  return (
    <button type="button" onClick={onClick} data-testid={testId}
      className="flex w-full min-h-[40px] items-center gap-2 border-t border-[var(--border-secondary)] text-left text-xs first:border-t-0 hover:text-[var(--text-primary)]">
      <span className="min-w-0 truncate font-medium text-[var(--text-primary)]">{label}</span>
      <span data-testid={testId ? `${testId}-meta` : undefined} data-tone={metaTone}
        className={`ml-auto truncate ${metaTone === "error" ? "text-[var(--severity-error-fg)]" : "text-[var(--text-muted)]"}`}>{meta}</span>
      <Icon path={mdiChevronRight} size={0.6} className="shrink-0 text-[var(--text-muted)]" />
    </button>
  );
}

/** Why Endpoint/Models/JSON cannot be edited (`provider_overrides.<code>` from the server). */
function readOnlyReasonText(reason: string | undefined): string {
  switch (reason) {
    case "provider_overrides.has_comments":
      return i18nT("providerAdvanced.readOnly.hasComments", undefined, "models.json contains // comments, which saving would drop. Edit it by hand to change these settings.");
    case "provider_overrides.set_by_extension":
      return i18nT("providerAdvanced.readOnly.setByExtension", undefined, "An extension sets this provider's models, so they can't be edited here.");
    case "provider_overrides.unreadable":
      return i18nT("providerAdvanced.readOnly.unreadable", undefined, "models.json can't be read by pi. Fix the file by hand first.");
    case "provider_overrides.legacy_shape":
      return i18nT("providerAdvanced.readOnly.legacyShape", undefined, "models.json uses an older layout without a providers section.");
    case "provider_overrides.invalid_before":
      return i18nT("providerAdvanced.readOnly.invalidBefore", undefined, "models.json already fails pi's checks. Fix it by hand first.");
    case "package_credential_empty":
      return i18nT("packageProviders.json.credentialEmpty", undefined, "Nothing is saved for this provider yet.");
    default:
      return i18nT("providerAdvanced.readOnly.generic", { reason: reason ?? "" }, `These settings can't be edited here (${reason ?? ""}).`);
  }
}

export function ReadOnlyNotice({ reason }: { reason: string | undefined }) {
  return (
    <p data-testid="advanced-read-only" className="text-xs text-[var(--text-muted)]">
      {readOnlyReasonText(reason)}
    </p>
  );
}

// ── Endpoint ─────────────────────────────────────────────────────────────────

export function EndpointPane({ showUrl, url, onUrl, urlPlaceholder, headersText, onHeadersText, headersError, readOnly, reason }: {
  /** Custom endpoints keep their URL in the main pane. */
  showUrl: boolean;
  url: string;
  onUrl: (v: string) => void;
  urlPlaceholder?: string;
  headersText: string;
  onHeadersText: (v: string) => void;
  headersError: string | null;
  readOnly: boolean;
  reason?: string;
}) {
  return (
    <div className="space-y-3" data-testid="pane-endpoint">
      {readOnly ? <ReadOnlyNotice reason={reason} /> : null}
      {showUrl ? (
        <TextField label={i18nT("providerAdvanced.endpoint.url", undefined, "URL")} hint={null} mono value={url} onChange={onUrl}
          placeholder={urlPlaceholder ?? "https://"} disabled={readOnly} testIds={{ control: "endpoint-url" }} />
      ) : null}
      <TextAreaField label={i18nT("providerAdvanced.endpoint.headers", undefined, "Headers")}
        hint={i18nT("providerAdvanced.endpoint.headersHint", undefined, "One Name: value per line. A masked value is kept unless you edit it.")}
        mono rows={3} value={headersText} onChange={onHeadersText} disabled={readOnly} error={headersError}
        testIds={{ control: "endpoint-headers", error: "endpoint-headers-error" }} />
    </div>
  );
}

// ── Models ───────────────────────────────────────────────────────────────────

export function ModelsPane({ ids, onOpen, onAdd, readOnly, reason }: {
  ids: string[];
  onOpen: (id: string) => void;
  onAdd: (id: string) => void;
  readOnly: boolean;
  reason?: string;
}) {
  const [adding, setAdding] = useState("");
  return (
    <div data-testid="pane-models">
      {readOnly ? <ReadOnlyNotice reason={reason} /> : null}
      {ids.map((id, i) => <PaneLink key={id} label={id} onClick={() => onOpen(id)} testId={`open-model-${i}`} />)}
      {!readOnly ? (
        <div className="mt-2 flex items-end gap-2">
          <div className="flex-1">
            <TextField label={i18nT("providerAdvanced.models.addLabel", undefined, "Model id")} hint={null} mono value={adding} onChange={setAdding}
              testIds={{ control: "models-add-id" }} />
          </div>
          <button type="button" className={PANE_BUTTON} disabled={adding.trim() === ""} data-testid="models-add"
            onClick={() => { onAdd(adding.trim()); setAdding(""); }}>
            {i18nT("providerAdvanced.models.add", undefined, "Add model")}
          </button>
        </div>
      ) : null}
    </div>
  );
}

// ── One model ────────────────────────────────────────────────────────────────

export interface ModelPaneTexts {
  contextWindow?: string;
  maxTokens?: string;
}

export function ModelPane({ settings, effective, texts, onText, errors, onReasoning, onVision, readOnly, reason }: {
  settings: ProviderModelOverride | undefined;
  effective?: { contextWindow?: number; maxTokens?: number; reasoning?: boolean; vision?: boolean };
  texts: ModelPaneTexts;
  onText: (field: "contextWindow" | "maxTokens", v: string) => void;
  errors: ModelPaneTexts;
  onReasoning: (v: boolean) => void;
  onVision: (v: boolean) => void;
  readOnly: boolean;
  reason?: string;
}) {
  const shown = (field: "contextWindow" | "maxTokens") => texts[field] ?? (settings?.[field] !== undefined ? String(settings[field]) : "");
  const hint = (field: "contextWindow" | "maxTokens") => (effective?.[field] !== undefined ? String(effective[field]) : undefined);
  return (
    <div className="space-y-3" data-testid="pane-model">
      {readOnly ? <ReadOnlyNotice reason={reason} /> : null}
      <TextField label={i18nT("providerAdvanced.model.contextWindow", undefined, "Context window")} hint={null} mono
        value={shown("contextWindow")} onChange={(v) => onText("contextWindow", v)} placeholder={hint("contextWindow")} disabled={readOnly}
        error={errors.contextWindow ?? null} testIds={{ control: "model-context-window", error: "model-context-window-error" }} />
      <TextField label={i18nT("providerAdvanced.model.maxTokens", undefined, "Max output")} hint={null} mono
        value={shown("maxTokens")} onChange={(v) => onText("maxTokens", v)} placeholder={hint("maxTokens")} disabled={readOnly}
        error={errors.maxTokens ?? null} testIds={{ control: "model-max-tokens", error: "model-max-tokens-error" }} />
      <ToggleField label={i18nT("providerAdvanced.model.vision", undefined, "Accepts images")} hint={null}
        value={settings?.input ? settings.input.includes("image") : (effective?.vision ?? false)} onChange={onVision} disabled={readOnly}
        testIds={{ control: "model-vision" }} />
      <ToggleField label={i18nT("providerAdvanced.model.thinking", undefined, "Thinking")} hint={null}
        value={settings?.reasoning ?? effective?.reasoning ?? false} onChange={onReasoning} disabled={readOnly}
        testIds={{ control: "model-thinking" }} />
    </div>
  );
}

// ── JSON ─────────────────────────────────────────────────────────────────────

/**
 * `testId` / `hint` let two panes live in one dialog (package registration + credential): the root id is
 * `testId` (default `pane-json`), the control `<id base>-text` and the error `<id base>-error`.
 * See change: package-provider-setup (D5).
 */
export function JsonPane({ text, onText, error, readOnly, disabled, reason, label, testId, hint }: {
  text: string;
  onText: (v: string) => void;
  error: string | null;
  readOnly: boolean;
  /** Temporarily non-editable (e.g. a save is pending) without the read-only notice. */
  disabled?: boolean;
  reason?: string;
  label: string;
  testId?: string;
  hint?: string;
}) {
  const base = testId ?? "json";
  return (
    <div data-testid={testId ?? "pane-json"} className="space-y-3">
      {readOnly ? <ReadOnlyNotice reason={reason} /> : null}
      <TextAreaField label={label}
        hint={hint ?? i18nT("providerAdvanced.json.hint", undefined, "Every other setting pi supports.")}
        mono rows={12} value={text} onChange={onText} disabled={readOnly || disabled} error={error}
        testIds={{ control: `${base}-text`, error: `${base}-error` }} />
    </div>
  );
}
