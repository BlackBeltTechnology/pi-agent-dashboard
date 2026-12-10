/**
 * User-visible notices for the tutorial's "Refresh screenshots" / "Reset to shipped" results
 * (`HomeFrame` status line). Pure: result in, translated sentence out. English defaults live here (the client's
 * convention); `hu` / `zh-CN` are in the core catalogs under `homeFrame.shots.*`.
 *
 * See change: add-welcome-tutorial (task 5.8).
 */
import type { WelcomeShotsRefreshResult, WelcomeShotsResetResult } from "@blackbelt-technology/pi-dashboard-shared/welcome-shots.js";
import type { t as Translate } from "../i18n/i18n.js";

export function describeRefreshResult(t: typeof Translate, r: WelcomeShotsRefreshResult): string {
  if (r.ok) {
    if (r.produced === 0) {
      return t(
        "homeFrame.shots.nothing",
        { failed: r.failed, skipped: r.skipped },
        `No screenshot could be refreshed (${r.failed} failed, ${r.skipped} skipped). The shipped screenshots stay.`,
      );
    }
    return t(
      "homeFrame.shots.done",
      { produced: r.produced, skipped: r.skipped, failed: r.failed },
      `Screenshots refreshed: ${r.produced} updated, ${r.skipped} skipped, ${r.failed} failed.`,
    );
  }
  switch (r.code) {
    case "no-driver":
      return r.agentBrowser
        ? t(
            "homeFrame.shots.noDriverAgentBrowser",
            undefined,
            "Screenshots cannot be refreshed: agent-browser is installed, but refreshing needs Playwright with Chromium (npx playwright install chromium). The shipped screenshots stay.",
          )
        : t(
            "homeFrame.shots.noDriver",
            undefined,
            "Screenshots cannot be refreshed: no browser driver was found. Install Playwright with Chromium (npx playwright install chromium). The shipped screenshots stay.",
          );
    case "busy":
      return t("homeFrame.shots.busy", undefined, "A screenshot refresh is already running.");
    case "runner-missing":
      return t("homeFrame.shots.runnerMissing", undefined, "This build cannot capture screenshots. The shipped screenshots stay.");
    case "auth-refused":
      return t(
        "homeFrame.shots.authRefused",
        undefined,
        "Screenshots cannot be refreshed: the dashboard did not admit the capture browser (local proof was refused). The shipped screenshots stay.",
      );
    case "timeout":
      return t("homeFrame.shots.timeout", undefined, "Refreshing took too long and was stopped. Screenshots not yet replaced stay as shipped.");
    default:
      return t("homeFrame.shots.failed", { message: r.message }, `Screenshots could not be refreshed: ${r.message}`);
  }
}

export function describeResetResult(t: typeof Translate, r: WelcomeShotsResetResult): string {
  if (r.ok) {
    return r.restored
      ? t("homeFrame.shots.resetDone", { files: r.files }, `Shipped screenshots restored (${r.files} files).`)
      : t("homeFrame.shots.resetNone", undefined, "Your refreshed screenshots were removed; this build ships none.");
  }
  return r.code === "busy"
    ? t("homeFrame.shots.busy", undefined, "A screenshot refresh is already running.")
    : t("homeFrame.shots.resetFailed", { message: r.message }, `Could not restore the shipped screenshots: ${r.message}`);
}
