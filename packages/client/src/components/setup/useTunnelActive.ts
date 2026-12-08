/**
 * Whether the tunnel is connected (`GET /api/tunnel-status` reads "active"), re-read while enabled.
 * "From anywhere" shows the pairing view only while it is. See change: redesign-settings-ux-and-onboarding.
 */
import { useEffect, useState } from "react";
import { getTunnelStatus } from "../../lib/gateway/gateway-api.js";

const POLL_MS = 3000;

export function useTunnelActive(enabled: boolean): boolean {
  const [active, setActive] = useState(false);
  useEffect(() => {
    if (!enabled) return;
    let live = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const tick = async () => {
      const s = await getTunnelStatus();
      if (!live) return;
      setActive(s?.status === "active");
      timer = setTimeout(() => void tick(), POLL_MS);
    };
    void tick();
    return () => {
      live = false;
      if (timer) clearTimeout(timer);
    };
  }, [enabled]);
  return enabled && active;
}
