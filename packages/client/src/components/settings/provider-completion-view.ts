/**
 * Pure view logic for the provider completion test on the Connected rows: which rows offer Test, and the
 * one line under a tested row. Kept free of React so the per-kind rule and every outcome's sentence are
 * testable without a render. See change: add-provider-completion-test (spec: provider-auth-ui; D8).
 */
import type { CompletionHealth, ProviderTestBody } from "../../lib/api/providers-api.js";
import { t as i18nT } from "../../lib/i18n/i18n.js";

/** The row facts the Test affordance depends on. */
export type TestAffordanceRow =
  | { source: "auth"; id: string; name: string; kind: "subscription" | "api-key" | "environment"; envVar?: string }
  | { source: "custom"; id: string; name: string };

export type TestAffordance =
  | { test: true; source: ProviderTestBody["source"]; id: string; accessibleName: string }
  | { test: false; label: string };

/**
 * Every Connected row offers Test, copies included — except an Environment row with no variable name
 * (ambient credentials the server cannot reach), which reads "Not testable here" instead.
 */
export function rowTestAffordance(row: TestAffordanceRow): TestAffordance {
  if (row.source === "auth" && row.kind === "environment" && !row.envVar) {
    return { test: false, label: i18nT("providers.test.notTestable", undefined, "Not testable here") };
  }
  return {
    test: true,
    source: row.source,
    id: row.id,
    accessibleName: i18nT("providers.test.testRow", { name: row.name }, `Test ${row.name}`),
  };
}

export type CompletionLine =
  | { kind: "ok" | "warning" | "info"; text: string }
  | { kind: "error"; text: string; /** The scrubbed upstream error, behind "Copy details". */ details?: string };

export function formatLatency(ms: number): string {
  return ms < 1000 ? `${Math.round(ms)} ms` : `${(ms / 1000).toFixed(1)} s`;
}

export function formatAge(at: number, now: number): string {
  const min = Math.floor((now - at) / 60_000);
  if (min < 1) return i18nT("providers.test.justNow", undefined, "just now");
  if (min < 60) return i18nT("providers.test.minAgo", { count: min }, `${min} min ago`);
  const hours = Math.floor(min / 60);
  if (hours < 24) return i18nT("providers.test.hourAgo", { count: hours }, `${hours} h ago`);
  const days = Math.floor(hours / 24);
  return i18nT("providers.test.dayAgo", { count: days }, `${days} d ago`);
}

/**
 * The line under a tested row: the pass (model, reply time, age), a warning, why a row cannot be tested,
 * or an inline error saying what to do. `null` when there is nothing to say (no result, or a pending /
 * busy answer, which is no result).
 */
export function completionLine(c: CompletionHealth | undefined, opts: { fromServer: boolean; now: number }): CompletionLine | null {
  if (!c) return null;
  const fromServer = opts.fromServer ? ` · ${i18nT("providers.test.fromServer", undefined, "tested from the dashboard server")}` : "";
  const model = c.model ?? i18nT("providers.test.theModel", undefined, "The model");
  switch (c.outcome) {
    case "ok":
      return {
        kind: "ok",
        text: `${i18nT(
          "providers.test.answered",
          { model: c.model ?? "", time: formatLatency(c.latencyMs ?? 0), age: formatAge(c.testedAt, opts.now) },
          `${c.model ?? ""} answered in ${formatLatency(c.latencyMs ?? 0)} · ${formatAge(c.testedAt, opts.now)}`,
        )}${fromServer}`,
      };
    case "rate-limited":
      return { kind: "warning", text: i18nT("providers.test.rateLimitedLine", undefined, "The provider is busy or your quota is used up. Sessions may see the same.") };
    case "not-usable":
      return { kind: "warning", text: c.reason ?? i18nT("providers.test.notUsableLine", undefined, "The dashboard's model runtime cannot use this credential.") };
    case "not-testable":
      return { kind: "info", text: c.reason ?? i18nT("providers.test.notTestableLine", undefined, "The dashboard cannot test this credential from here.") };
    case "auth-rejected":
      return { kind: "error", text: `${i18nT("providers.test.rejectedLine", undefined, "The provider refused the credential. Sign in again or replace the key with Edit.")}${fromServer}`, details: c.error };
    case "model-unavailable":
      return { kind: "error", text: `${i18nT("providers.test.unavailableLine", { model }, `${model} is not available on this account. Pick another model from ⋮.`)}${fromServer}`, details: c.error };
    case "timeout":
      return { kind: "error", text: `${i18nT("providers.test.timeoutLine", { model }, `${model} did not answer within 15 s.`)}${fromServer}`, details: c.error };
    case "failed":
      return { kind: "error", text: `${i18nT("providers.test.failedLine", undefined, "The test call failed. Copy the details to see why.")}${fromServer}`, details: c.error };
    default:
      return null;
  }
}
