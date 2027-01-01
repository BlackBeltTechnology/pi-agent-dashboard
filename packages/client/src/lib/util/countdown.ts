import { useEffect, useState } from "react";

/** m:ss rendering of a remaining duration; never below 0:00. */
export function formatCountdown(totalSeconds: number): string {
  const s = Math.max(0, Math.floor(totalSeconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

/** Seconds left until `deadline` (epoch ms), ticking every second; undefined without one. */
export function useSecondsUntil(deadline: number | undefined): number | undefined {
  const [clock, setClock] = useState(() => ({ deadline, now: Date.now() }));
  // A new deadline is measured from now, in this same render: an older `now` would show too much time.
  const now = clock.deadline === deadline ? clock.now : Date.now();
  if (clock.deadline !== deadline) setClock({ deadline, now });
  useEffect(() => {
    if (deadline === undefined) return;
    const timer = setInterval(() => setClock({ deadline, now: Date.now() }), 1000);
    return () => clearInterval(timer);
  }, [deadline]);
  return deadline === undefined ? undefined : Math.max(0, Math.round((deadline - now) / 1000));
}
