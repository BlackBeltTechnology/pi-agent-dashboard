/**
 * Health pill for custom-endpoint surfaces (dialog pane + connected row).
 *
 * Five registers per provider-connection-test: connected (success, model count),
 * error (warning, HTTP status), unreachable (error, no status), not tested
 * (neutral), plus the pending register a single-provider write shows while its
 * detached probe is in flight (F10). Rendered by the shared status pill; the raw
 * error text sits behind "Copy details" (align-ui-contract-recipes).
 *
 * Completion registers (add-provider-completion-test, D8): every connected row — credential kinds
 * and copies included — shows the outcome of the last tiny completion test (Responds, Testing…,
 * Waiting for models…, Rate-limited, Model unavailable, Not usable, Not testable here,
 * Key rejected · status, No answer, Failed). A finished result replaces the probe's pill, except
 * not-usable / not-testable: those keep a custom row's probe pill (the reason shows on the row's line).
 *
 * Moved from SettingsPanel.tsx's LlmProviderCard (the Save-bar draft card this
 * change deletes). See change: redesign-providers-settings-page.
 */
import { SettingsActionError, SettingsStatusPill, type SettingsStatusTone } from "@blackbelt-technology/dashboard-plugin-runtime";
import { mdiLoading } from "@mdi/js";
import { type ReactNode, useId } from "react";
import type { CompletionHealth, ProviderHealth } from "../../lib/api/providers-api.js";
import { t as i18nT } from "../../lib/i18n/i18n.js";

/** A live Test response (POST /api/providers/test), already normalized. */
export type LiveTestResult =
  | { ok: true; modelCount: number }
  | { ok: false; status?: number; error: string };

export type PillView =
  | { kind: "testing" }
  | { kind: "ok"; modelCount: number }
  | { kind: "error"; status: number; error: string }
  | { kind: "unreachable"; error: string }
  | { kind: "pending" }
  | { kind: "not-tested" }
  | { kind: "completion-testing" }
  | { kind: "waiting" }
  | { kind: "responds" }
  | { kind: "rate-limited" }
  | { kind: "auth-rejected"; status?: number }
  | { kind: "model-unavailable" }
  | { kind: "not-usable" }
  | { kind: "not-testable" }
  | { kind: "no-answer" }
  | { kind: "failed" };

/** The pill a finished (or pending) completion result shows; `null` for a `busy` answer, which is no result. */
function completionView(c: CompletionHealth): PillView | null {
  switch (c.outcome) {
    case "ok": return { kind: "responds" };
    case "pending": return { kind: "waiting" };
    case "rate-limited": return { kind: "rate-limited" };
    case "auth-rejected": return { kind: "auth-rejected", status: c.status };
    case "model-unavailable": return { kind: "model-unavailable" };
    case "not-usable": return { kind: "not-usable" };
    case "not-testable": return { kind: "not-testable" };
    case "timeout": return { kind: "no-answer" };
    case "failed": return { kind: "failed" };
    default: return null;
  }
}

export function derivePillView(args: {
  testing?: boolean;
  live?: LiveTestResult | null;
  /** A write just landed and its detached probe has not been reconciled yet. */
  pending?: boolean;
  health?: ProviderHealth;
  /** Last completion-test result of the row (add-provider-completion-test). */
  completion?: CompletionHealth;
  /** A completion test of the row is running or scheduled. */
  completionTesting?: boolean;
}): PillView {
  if (args.testing) return { kind: "testing" };
  if (args.completionTesting) return { kind: "completion-testing" };
  const done = args.completion ? completionView(args.completion) : null;
  const keepsProbe = done?.kind === "not-usable" || done?.kind === "not-testable";
  if (done && !keepsProbe) return done;
  const probe = probeView(args);
  // not-usable / not-testable: a probe that actually ran keeps the pill; otherwise the completion's word shows.
  return done && probe.kind === "not-tested" ? done : probe;
}

function probeView(args: { live?: LiveTestResult | null; pending?: boolean; health?: ProviderHealth }): PillView {
  if (args.live) {
    return args.live.ok
      ? { kind: "ok", modelCount: args.live.modelCount }
      : args.live.status !== undefined
        ? { kind: "error", status: args.live.status, error: args.live.error }
        : { kind: "unreachable", error: args.live.error };
  }
  if (args.pending) return { kind: "pending" };
  const health = args.health;
  if (!health) return { kind: "not-tested" };
  if (health.ok) return { kind: "ok", modelCount: health.modelCount ?? 0 };
  return health.status !== undefined
    ? { kind: "error", status: health.status, error: health.error ?? "" }
    : { kind: "unreachable", error: health.error ?? "" };
}

/** The tone of each completion register — colour never carries the meaning alone: the word does. */
const COMPLETION_TONE = {
  "completion-testing": "info",
  waiting: "info",
  responds: "success",
  "rate-limited": "warning",
  "auth-rejected": "error",
  "model-unavailable": "warning",
  "not-usable": "warning",
  "not-testable": "neutral",
  "no-answer": "error",
  failed: "error",
} as const satisfies Record<string, SettingsStatusTone>;

type CompletionPillView = Extract<PillView, { kind: keyof typeof COMPLETION_TONE }>;

const isCompletionView = (view: PillView): view is CompletionPillView => view.kind in COMPLETION_TONE;

/** The word each completion register shows (also its accessible text). */
function completionWord(view: CompletionPillView): string {
  switch (view.kind) {
    case "completion-testing": return i18nT("providers.test.testing", undefined, "Testing…");
    case "waiting": return i18nT("providers.test.waiting", undefined, "Waiting for models…");
    case "responds": return i18nT("providers.test.responds", undefined, "Responds");
    case "rate-limited": return i18nT("providers.test.rateLimited", undefined, "Rate-limited");
    case "auth-rejected":
      return view.status !== undefined
        ? i18nT("providers.test.keyRejectedStatus", { status: view.status }, `Key rejected · ${view.status}`)
        : i18nT("providers.test.keyRejected", undefined, "Key rejected");
    case "model-unavailable": return i18nT("providers.test.modelUnavailable", undefined, "Model unavailable");
    case "not-usable": return i18nT("providers.test.notUsable", undefined, "Not usable");
    case "not-testable": return i18nT("providers.test.notTestable", undefined, "Not testable here");
    case "no-answer": return i18nT("providers.test.noAnswer", undefined, "No answer");
    case "failed": return i18nT("providers.test.failed", undefined, "Failed");
  }
}

/** The word a view's pill shows. Pure, so the register matrix is testable without a render. */
export function pillWord(view: PillView): string {
  switch (view.kind) {
    case "testing": return i18nT("common.testing", undefined, "Testing...");
    case "pending": return i18nT("providers.pendingProbe", undefined, "Checking connection…");
    case "ok":
      return view.modelCount > 0
        ? i18nT("settings.connectedModels", { count: view.modelCount }, `Connected · ${view.modelCount} models`)
        : i18nT("settings.connectedOnly", undefined, "Connected");
    case "not-tested": return i18nT("settings.providerNotTested", undefined, "Not tested");
    case "error": return String(view.status);
    case "unreachable": return i18nT("settings.providerUnreachable", undefined, "Unreachable");
    default: return completionWord(view);
  }
}

/** The pill itself: the shared status pill in a wrapper that keeps the stable test id and state (announced politely, WCAG 4.1.3). */
function HealthPill({ state, tone, icon, spinning, children }: { state: string; tone: SettingsStatusTone; icon?: string; spinning?: boolean; children: ReactNode }) {
  return (
    <span data-testid="health-pill" data-state={state} role="status" className="inline-flex">
      <SettingsStatusPill tone={tone} icon={icon} spinning={spinning}>
        {children}
      </SettingsStatusPill>
    </span>
  );
}

export function ProviderHealthPill({ view }: { view: PillView }) {
  const errorId = useId();
  if (isCompletionView(view)) {
    const busy = view.kind === "completion-testing" || view.kind === "waiting";
    return (
      <HealthPill state={view.kind === "completion-testing" ? "testing" : view.kind} tone={COMPLETION_TONE[view.kind]} icon={busy ? mdiLoading : undefined} spinning={busy}>
        {pillWord(view)}
      </HealthPill>
    );
  }
  if (view.kind === "testing" || view.kind === "pending") {
    return (
      <HealthPill state={view.kind} tone="info" icon={mdiLoading} spinning>
        {pillWord(view)}
      </HealthPill>
    );
  }
  if (view.kind === "ok" || view.kind === "not-tested") {
    return (
      <HealthPill state={view.kind} tone={view.kind === "ok" ? "success" : "neutral"}>
        {pillWord(view)}
      </HealthPill>
    );
  }
  const isError = view.kind === "error";
  return (
    <>
      <HealthPill state={view.kind} tone={isError ? "warning" : "error"}>
        {pillWord(view)}
      </HealthPill>
      {view.error && (
        <SettingsActionError id={errorId} testId="provider-error-line" details={view.error}>
          {i18nT("providers.healthErrorLine", undefined, "The connection test didn't pass. Copy the details to see why.")}
        </SettingsActionError>
      )}
    </>
  );
}
