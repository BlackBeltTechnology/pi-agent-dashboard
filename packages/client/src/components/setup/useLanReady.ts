/**
 * After a `bindHost` change the server restarts; pairing is only offered once it answers on a LAN
 * address (a non-loopback URL from `/api/pair/reachable-urls`). Polls until it does. `enabled: false`
 * is ready at once (no restart pending). See change: redesign-settings-ux-and-onboarding (task 17.6).
 */
import { useEffect, useState } from "react";
import { reachableUrls } from "../../lib/pairing/paired-devices-api.js";

const POLL_MS = 1500;
const LOOPBACK = /^(localhost|127\.|\[?::1\]?$)/;

async function lanAnswers(): Promise<boolean> {
  try {
    const urls = await reachableUrls();
    const lan = urls.find((u) => {
      try { return !LOOPBACK.test(new URL(u).hostname); } catch { return false; }
    });
    if (!lan) return false;
    // `no-cors`: an opaque response still proves the address answers.
    await fetch(`${lan.replace(/\/$/, "")}/api/health`, { mode: "no-cors" });
    return true;
  } catch {
    return false;
  }
}

export function useLanReady(enabled: boolean): boolean {
  const [ready, setReady] = useState(!enabled);
  useEffect(() => {
    if (!enabled) {
      setReady(true);
      return;
    }
    setReady(false);
    let live = true;
    const tick = async () => {
      if (await lanAnswers()) {
        if (live) setReady(true);
        return;
      }
      if (live) timer = setTimeout(() => void tick(), POLL_MS);
    };
    let timer: ReturnType<typeof setTimeout> | undefined;
    void tick();
    return () => {
      live = false;
      if (timer) clearTimeout(timer);
    };
  }, [enabled]);
  return ready;
}
