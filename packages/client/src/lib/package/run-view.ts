/**
 * Pure text + routing helpers for the add-ons run: the queue strip line and the run banner
 * (design D7). Both render from `RunSummary` + `ReloadOffer` (queue state) only.
 *
 * See change: addons-queue-strip-and-result-banners (D7).
 */
import type { FailedJob, ReloadOffer, RunJobAction, RunSummary } from "@blackbelt-technology/pi-dashboard-shared/browser-protocol.js";
import { t as i18nT } from "../i18n/i18n.js";

export type RunTone = "success" | "error";
export type AddonsTabId = "installed" | "updates" | "discover";

/** The tab holding a failed row: install → Browse, update → Updates, everything else → Installed. */
export function tabForFailure(action: RunJobAction): AddonsTabId {
  if (action === "install") return "discover";
  if (action === "update") return "updates";
  return "installed";
}

/** The failure `Show` points at: the newest failed job. */
export function lastFailure(run: RunSummary): FailedJob | undefined {
  return run.failed[run.failed.length - 1];
}

/** "Installing pi-flows" / "Updating pi" — the running job's verb phrase. */
export function currentHead(current: NonNullable<RunSummary["current"]>): string {
  const name = current.label;
  switch (current.action) {
    case "install":
      return i18nT("packages.summary.installing", { name }, `Installing ${name}`);
    case "update":
      return i18nT("packages.summary.updating", { name }, `Updating ${name}`);
    case "remove":
      return i18nT("packages.summary.removing", { name }, `Removing ${name}`);
    case "move":
      return i18nT("packages.summary.moving", { name }, `Moving ${name}`);
    case "reset":
      return i18nT("packages.summary.resetting", { name }, `Resetting ${name}`);
    default:
      return i18nT("packages.run.updatingPi", undefined, "Updating pi");
  }
}

/** Left part of the strip line while the run goes on (no failure / question parts). */
export function runningLine(run: RunSummary): string {
  if (!run.current) {
    return i18nT(
      "packages.run.finishing",
      { finished: run.finished, total: run.total },
      `Finishing · ${run.finished} of ${run.total}`,
    );
  }
  const position = Math.min(run.finished + 1, run.total);
  const head = i18nT(
    "packages.run.progress",
    { head: currentHead(run.current), position, total: run.total },
    `${currentHead(run.current)} · ${position} of ${run.total}`,
  );
  const queued = Math.max(0, run.total - run.finished - 1);
  return queued > 0 ? `${head} · ${i18nT("common.queuedCount", { count: queued }, `${queued} queued`)}` : head;
}

const failedToKey: Record<Exclude<RunJobAction, "pi-core">, [string, (label: string) => string]> = {
  install: ["packages.run.failedInstall", (label) => `${label} failed to install.`],
  update: ["packages.run.failedUpdate", (label) => `${label} failed to update.`],
  remove: ["packages.run.failedRemove", (label) => `${label} failed to remove.`],
  move: ["packages.run.failedMove", (label) => `${label} failed to move.`],
  reset: ["packages.run.failedReset", (label) => `${label} failed to reset.`],
};

/** Error banner text: "<label> failed to install." (pi-core: "pi update failed."; several: "N add-ons failed."). */
export function failureText(run: RunSummary): string {
  const f = lastFailure(run);
  if (run.failedCount > 1 || !f) {
    return i18nT("packages.run.failedMany", { count: run.failedCount }, `${run.failedCount} add-ons failed.`);
  }
  if (f.action === "pi-core") return i18nT("packages.run.failedPiCore", undefined, "pi update failed.");
  const [key, fallback] = failedToKey[f.action];
  return i18nT(key, { label: f.label }, fallback(f.label));
}

/** "Installed" / "Updated" / "Removed" when every succeeded job shares it (pi-core = Updated), else "Changed". */
export function resultVerb(actions: readonly RunJobAction[]): string {
  const verbs = new Set(
    actions.map((a) => (a === "install" ? "installed" : a === "update" || a === "pi-core" ? "updated" : a === "remove" ? "removed" : "changed")),
  );
  const v = verbs.size === 1 ? [...verbs][0] : "changed";
  switch (v) {
    case "installed":
      return i18nT("packages.run.verb.installed", undefined, "Installed");
    case "updated":
      return i18nT("packages.run.verb.updated", undefined, "Updated");
    case "removed":
      return i18nT("packages.run.verb.removed", undefined, "Removed");
    default:
      return i18nT("packages.run.verb.changed", undefined, "Changed");
  }
}

export function reloadQuestion(): string {
  return i18nT("packages.run.reloadQuestion", undefined, "Reload all sessions?");
}

/** Result banner for an ended run with an offer: "Installed 2 of 3 add-ons. x failed. Reload all sessions?" */
export function resultText(run: RunSummary): { text: string; tone: RunTone } {
  const verb = resultVerb(run.succeededActions);
  const n = run.succeeded;
  const total = run.total;
  const partial = run.failedCount > 0;
  const summary = partial
    ? i18nT("packages.run.summaryPartial", { verb, count: n, total }, `${verb} ${n} of ${total} add-ons.`)
    : n === 1
      ? i18nT("packages.run.summaryOne", { verb }, `${verb} 1 add-on.`)
      : i18nT("packages.run.summaryMany", { verb, count: n }, `${verb} ${n} add-ons.`);
  const f = lastFailure(run);
  const failure = !partial
    ? null
    : run.failedCount === 1 && f
      ? i18nT("packages.run.jobFailed", { label: f.label }, `${f.label} failed.`)
      : i18nT("packages.run.nFailed", { count: run.failedCount }, `${run.failedCount} failed.`);
  return { text: [summary, failure, reloadQuestion()].filter(Boolean).join(" "), tone: partial ? "error" : "success" };
}

export type BannerModel =
  | { kind: "failure"; text: string; running: boolean }
  | { kind: "result"; text: string; tone: RunTone; endId: string };

/**
 * The `pkg-run` banner for the current queue state, or `null` (design D7). `hidden` holds
 * `run.id + "running"` keys the user dismissed in this browser.
 */
export function deriveRunBanner(run: RunSummary | null, offer: ReloadOffer | null, hidden: ReadonlySet<string>): BannerModel | null {
  if (!run) return null;
  if (run.phase === "running") {
    if (run.failedCount === 0 || hidden.has(`${run.id}running`)) return null;
    return { kind: "failure", text: failureText(run), running: true };
  }
  if (offer && run.endId) {
    const r = resultText(run);
    return { kind: "result", text: r.text, tone: r.tone, endId: run.endId };
  }
  return run.failedCount > 0 ? { kind: "failure", text: failureText(run), running: false } : null;
}
