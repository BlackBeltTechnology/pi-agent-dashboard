/**
 * Sticky notification for the cold-start recovery offer, pushed into the shared
 * notification stack (key `recovery`, so both shell mounts dedupe). Never
 * auto-times-out (a recovery offer must not silently vanish). Renders no DOM. Reopen routes each candidate
 * through the normal resume flow; dismiss is non-destructive but DURABLE — it
 * sends `recovery_dismiss` to the server (which consumes the on-disk liveness
 * marker) before clearing the local bus, so the offer never re-appears on
 * reconnect, reload, or restart. Resuming any session clears the offer
 * upstream via the bus.
 * See changes: fix-recovery-offer-dismiss-and-phantom-reopen, addons-queue-strip-and-result-banners.
 */
import { useEffect, useRef, useState } from "react";
import { t as i18nT } from "../../lib/i18n/i18n.js";
import { notificationStack } from "../../lib/state/notification-stack.js";
import {
  clearRecoveryOffer,
  type RecoveryOffer,
  subscribeRecoveryOffer,
} from "../../lib/state/recovery-offer-bus.js";

const OWNER = "recovery";
const KEY = "recovery";
/** Live mounts (both app shells mount the host): the entry is withdrawn when the last one unmounts. */
let mounts = 0;

export function RecoveryOfferHost({ onReopen, onDismiss }: {
  /** Route the given candidate session ids through the resume flow. */
  onReopen: (sessionIds: string[]) => void;
  /**
   * Send `recovery_dismiss` with the offered session ids so the server
   * consumes the liveness markers (durable dismiss). Called BEFORE the local
   * bus clear. See change: fix-recovery-offer-dismiss-and-phantom-reopen.
   */
  onDismiss: (sessionIds: string[]) => void;
}) {
  const [offer, setOffer] = useState<RecoveryOffer | null>(null);
  // Re-render trigger fired once the liveness grace window elapses. `verifying`
  // itself is DERIVED synchronously from `graceUntil` vs `Date.now()` on every
  // render (below) so there is no first-paint flash where Reopen is briefly
  // actionable. This tick only schedules the flip at the deadline.
  const [, bumpAfterGrace] = useState(0);

  useEffect(() => subscribeRecoveryOffer(setOffer), []);

  const graceUntil = offer?.graceUntil;
  // While the window is open Reopen is NON-actionable, guarding the Class-2
  // double-spawn race at the UI: a still-alive bridge may reattach and retract
  // the candidate, and reopening early would spawn a second pi for one
  // sessionId. See change: fix-recovery-offer-bridge-liveness-gate.
  const verifying = graceUntil !== undefined && Date.now() < graceUntil;

  useEffect(() => {
    if (graceUntil === undefined) return;
    const remaining = graceUntil - Date.now();
    if (remaining <= 0) return;
    const id = setTimeout(() => bumpAfterGrace((n) => n + 1), remaining);
    return () => clearTimeout(id);
  }, [graceUntil]);

  const count = offer?.candidates.length ?? 0;
  const latest = useRef({ offer, verifying, onReopen, onDismiss });
  latest.current = { offer, verifying, onReopen, onDismiss };

  // One sticky entry under the stable key `recovery`: both shell mounts (and a changed session
  // set) update the same banner in place.
  useEffect(() => {
    if (!offer) {
      notificationStack.remove(OWNER, KEY);
      return;
    }
    notificationStack.push({
      owner: OWNER,
      key: KEY,
      variant: "neutral",
      text: i18nT("session.reopenNSessions", { count }, `Reopen ${count} session${count === 1 ? "" : "s"}?`),
      detail: verifying ? i18nT("session.recoveryVerifying", undefined, "Checking if still running…") : undefined,
      action: {
        label: i18nT("common.reopen", undefined, "Reopen"),
        disabled: verifying,
        onClick: () => {
          const cur = latest.current;
          if (cur.verifying || !cur.offer) return;
          cur.onReopen(cur.offer.candidates.map((c) => c.sessionId));
          clearRecoveryOffer();
        },
      },
      keepOnAction: true,
      durationMs: 0,
      onDismiss: () => {
        // Durable dismiss: tell the server to consume the liveness markers for the
        // offered sessions BEFORE clearing the local bus, so a reconnect/restart
        // never re-offers them.
        const cur = latest.current;
        if (cur.offer) cur.onDismiss(cur.offer.candidates.map((c) => c.sessionId));
        clearRecoveryOffer();
      },
    });
  }, [offer, count, verifying]);

  useEffect(() => {
    mounts++;
    return () => {
      mounts--;
      if (mounts === 0) notificationStack.remove(OWNER, KEY);
    };
  }, []);

  return null;
}
