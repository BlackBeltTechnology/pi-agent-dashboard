/**
 * Result text for a reload count that may carry a deferred count: a session busy
 * with a flow/subagent reloads once idle, so a save reports both numbers.
 * Deferred wording appears only when `deferred > 0`; otherwise the original text.
 *
 * See change: fix-reload-during-run (provider-auth-ui, pi-agent-settings-editor, pi-retry-settings).
 */
import { t as i18nT } from "./i18n/i18n.js";

/** `piSettings.saved` / `retry.saved` status line after a settings save. */
export function savedReloadText(scope: "piSettings" | "retry", reloaded: number, deferred = 0): string {
  return deferred > 0
    ? i18nT(`${scope}.savedDeferred`, { n: reloaded, d: deferred }, `Saved. Reloaded ${reloaded} connected session(s); ${deferred} waiting until idle.`)
    : i18nT(`${scope}.saved`, { n: reloaded }, `Saved. Reloaded ${reloaded} connected session(s).`);
}

/** Post-sign-in Radius MCP success toast. */
export function radiusMcpDoneText(reloaded: number, deferred = 0): string {
  return deferred > 0
    ? i18nT("providers.radiusMcpDoneDeferred", { count: reloaded, deferred }, `Radius MCP configured — ${reloaded} session(s) reloaded, ${deferred} waiting until idle`)
    : i18nT("providers.radiusMcpDone", { count: reloaded }, `Radius MCP configured — ${reloaded} session(s) reloaded`);
}
