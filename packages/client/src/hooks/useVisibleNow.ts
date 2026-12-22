import { useEffect, useState } from "react";

/**
 * Current time that advances every `intervalMs` while the document is visible,
 * for relative-time labels in a view that no longer re-renders for other
 * reasons. Stopped while hidden; catches up at once when shown.
 * See change: reduce-client-per-event-cost (D6).
 */
export function useVisibleNow(intervalMs: number): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    let timer: ReturnType<typeof setInterval> | undefined;
    const tick = () => setNow(Date.now());
    const sync = () => {
      clearInterval(timer);
      timer = document.hidden ? undefined : setInterval(tick, intervalMs);
    };
    const onVisibilityChange = () => {
      sync();
      if (!document.hidden) tick();
    };
    sync();
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, [intervalMs]);
  return now;
}
