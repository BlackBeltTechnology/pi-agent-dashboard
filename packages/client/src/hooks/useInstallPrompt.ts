import { useState, useEffect, useCallback, useRef } from "react";
import { detectShell } from "../lib/environment/detect-shell.js";

interface BeforeInstallPromptEvent extends Event {
  prompt(): Promise<{ outcome: "accepted" | "dismissed" }>;
}

export interface InstallPromptState {
  /** True when a deferred install prompt is available */
  canInstall: boolean;
  /** True when the app is running in standalone/installed mode */
  isInstalled: boolean;
  /** True on iOS Safari (no beforeinstallprompt support) when not standalone */
  isIOS: boolean;
  /** Trigger the deferred install prompt */
  prompt: () => Promise<void>;
}

/** Installed = any installed display mode or iOS `navigator.standalone` (shared detection). See change: add-client-environment-detection. */
function detectStandalone(): boolean {
  return detectShell().shell === "pwa";
}

function detectIOS(): boolean {
  const ua = navigator.userAgent;
  return /iPhone|iPad|iPod/.test(ua) && !detectStandalone();
}

export function useInstallPrompt(): InstallPromptState {
  const deferredPrompt = useRef<BeforeInstallPromptEvent | null>(null);
  const [canInstall, setCanInstall] = useState(false);
  const isInstalled = detectStandalone();
  const isIOS = detectIOS();

  useEffect(() => {
    const handler = (e: Event) => {
      e.preventDefault();
      deferredPrompt.current = e as BeforeInstallPromptEvent;
      setCanInstall(true);
    };
    window.addEventListener("beforeinstallprompt", handler);
    return () => window.removeEventListener("beforeinstallprompt", handler);
  }, []);

  const prompt = useCallback(async () => {
    const event = deferredPrompt.current;
    if (!event) return;
    await event.prompt();
    deferredPrompt.current = null;
    setCanInstall(false);
  }, []);

  return { canInstall, isInstalled, isIOS, prompt };
}
