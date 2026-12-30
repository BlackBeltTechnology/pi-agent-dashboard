import { mdiAlertCircleOutline, mdiCheck } from "@mdi/js";
import { Icon } from "@mdi/react";
import React, { type ReactNode, useCallback, useEffect, useRef, useState } from "react";
import { t as i18nT } from "../../lib/i18n/i18n.js";
import { copyText } from "../../lib/util/clipboard.js";

/** How long the ✓ / failed state stays before the button returns to idle. */
const COPIED_MS = 1500;
const FAILED_MS = 3000;

interface Props {
  getText: () => string;
  icon: ReactNode;
  title: string;
  /** Optional test id for the button. */
  testId?: string;
}

export function CopyButton({ getText, icon, title, testId }: Props) {
  const [outcome, setOutcome] = useState<"copied" | "failed" | null>(null);
  const mounted = useRef(true);
  const revertTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // The revert is a real timer, so an unmount inside that window
  // leaves a callback that fires against a dead tree. Under vitest/jsdom the
  // environment is gone by then and the setState throws `ReferenceError:
  // window is not defined`, reddening whatever suite was draining at the
  // time. Cancel on unmount.
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      if (revertTimer.current) clearTimeout(revertTimer.current);
    };
  }, []);

  const handleClick = useCallback(async () => {
    // `copyText` falls back to a hidden textarea + execCommand when the
    // Clipboard API is unavailable, rejects or hangs; only a true result shows
    // the ✓. A genuine failure shows the failed state, never nothing.
    // See change: fix-long-session-ux-degradation (D2).
    let ok = false;
    try {
      ok = await copyText(getText());
    } catch {
      // `getText` threw: nothing was copied.
    }
    if (!mounted.current) return; // unmounted while the copy was pending
    setOutcome(ok ? "copied" : "failed");
    // Re-clicking inside the window restarts the single timer rather than
    // orphaning the previous one.
    if (revertTimer.current) clearTimeout(revertTimer.current);
    revertTimer.current = setTimeout(
      () => {
        revertTimer.current = null;
        setOutcome(null);
      },
      ok ? COPIED_MS : FAILED_MS,
    );
  }, [getText]);

  const label = outcome === "failed" ? i18nT("common.copyFailed", undefined, "Copy failed — select and copy manually.") : title;

  return (
    <button
      type="button"
      onClick={handleClick}
      title={label}
      aria-label={label}
      data-testid={testId}
      className="px-1.5 py-0.5 min-w-[44px] min-h-[44px] md:min-w-0 md:min-h-0 text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)] rounded hover:bg-[var(--bg-surface)] transition-colors inline-flex items-center justify-center"
    >
      {outcome === "copied" ? (
        <Icon path={mdiCheck} size={0.6} />
      ) : outcome === "failed" ? (
        <Icon path={mdiAlertCircleOutline} size={0.6} color="var(--status-error)" />
      ) : (
        icon
      )}
    </button>
  );
}
