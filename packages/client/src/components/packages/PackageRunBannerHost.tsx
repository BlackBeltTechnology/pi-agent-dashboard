/**
 * Feeds the add-ons run banner (key `pkg-run`) into the notification stack from `packageQueue`
 * state: derived on mount and on every change, so a browser that connects later shows it too.
 * Renders no DOM. Mounted once in `App.tsx`.
 *
 * × on the running error banner hides it in this browser until the run ends (an in-memory set);
 * × on an ended banner answers the run (`reload: false`); its action answers `reload: true`.
 *
 * See change: addons-queue-strip-and-result-banners (D7).
 */
import { useEffect } from "react";
import { t as i18nT } from "../../lib/i18n/i18n.js";
import { packageQueue } from "../../lib/package/package-queue.js";
import { type BannerModel, deriveRunBanner } from "../../lib/package/run-view.js";
import { notificationStack } from "../../lib/state/notification-stack.js";

const OWNER = "package-queue";
const KEY = "pkg-run";

export function PackageRunBannerHost() {
  useEffect(() => {
    /** `run.id + "running"` keys the user dismissed here. A page reload clears it. */
    const hidden = new Set<string>();
    let shownSig = "";

    const push = (b: BannerModel, runId: string) => {
      const ended = b.kind === "result" || !b.running;
      notificationStack.push({
        owner: OWNER,
        key: KEY,
        variant: b.kind === "failure" ? "error" : b.tone,
        text: b.text,
        durationMs: 0,
        keepOnAction: true,
        skipWhenStrip: true,
        record: false, // live state: it stays until the run is answered
        action:
          b.kind === "result"
            ? { label: i18nT("packages.run.reload", undefined, "Reload"), onClick: () => void packageQueue.answerRun(true) }
            : undefined,
        onDismiss: () => {
          if (ended) void packageQueue.answerRun(false);
          else hidden.add(`${runId}running`);
        },
      });
    };

    const sync = () => {
      const { run, reloadOffer } = packageQueue.getView();
      const banner = deriveRunBanner(run, reloadOffer, hidden);
      if (!banner || !run) {
        shownSig = "";
        notificationStack.remove(OWNER, KEY);
        return;
      }
      // A re-derivation with the same content keeps the entry (and its timer) untouched.
      const sig = `${run.id}|${banner.kind}|${banner.text}|${banner.kind === "result" ? banner.tone : ""}`;
      if (sig === shownSig && notificationStack.has(OWNER, KEY)) return;
      shownSig = sig;
      push(banner, run.id);
    };

    sync();
    const off = packageQueue.subscribe(sync);
    return () => {
      off();
      notificationStack.remove(OWNER, KEY);
    };
  }, []);
  return null;
}
