/**
 * One coarse clock for remaining-time displays: `Date.now()` refreshed every
 * 30 s, and only while `active` (an open question has `expiresAt`). Run once
 * per panel or FLOWS badge and passed down — no per-card timers, no 1 s tick.
 * The core `useNow` is not used: plugins do not import the app shell.
 * See change: adopt-flow-parent-mailbox (D6; performance-optimization).
 */
import { useEffect, useState } from "react";

export const MINUTE_CLOCK_MS = 30_000;

export function useMinuteClock(active: boolean): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return;
    setNow(Date.now());
    const id = setInterval(() => setNow(Date.now()), MINUTE_CLOCK_MS);
    return () => clearInterval(id);
  }, [active]);
  return now;
}
