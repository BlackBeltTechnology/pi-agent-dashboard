import { useEffect, useMemo, useState } from "react";

const QUERY = "(max-width: 767px)";

/** True below the `md` breakpoint. Desktop when `matchMedia` is unavailable (jsdom, SSR). */
export function useIsPhone(): boolean {
  const mq = useMemo(() => (typeof window !== "undefined" && typeof window.matchMedia === "function" ? window.matchMedia(QUERY) : null), []);
  const [phone, setPhone] = useState(mq?.matches ?? false);
  useEffect(() => {
    if (!mq) return;
    const onChange = () => setPhone(mq.matches);
    onChange();
    mq.addEventListener?.("change", onChange);
    return () => mq.removeEventListener?.("change", onChange);
  }, [mq]);
  return phone;
}
