/**
 * Plugin toast tray: renders what plugins raise through `useShellToast()`. Mounted ONCE, beside
 * `FileAccessToastHost`, so both layouts (desktop and mobile) show it. Owns its OWN tray, because the App-level
 * tray is rendered only in the mobile branch and stays unchanged.
 * See change: redesign-kb-folder-page-and-stale-resolver.
 */
import { useEffect } from "react";
import { registerPluginToastSink } from "../../lib/plugins/plugin-toast.js";
import { Toast, useToast } from "../primitives/Toast.js";

export function PluginToastHost() {
  const { messages, showToast, dismissToast } = useToast();
  // Registered for as long as the tray is mounted. `showToast` is re-created per render but only closes over
  // a stable state setter, so one registration stays valid.
  // biome-ignore lint/correctness/useExhaustiveDependencies: showToast only closes over a stable state setter
  useEffect(
    () =>
      registerPluginToastSink((t) => showToast(t.text, t.variant ?? "neutral", { action: t.action, noAutoDismiss: t.noAutoDismiss })),
    [],
  );
  return <Toast messages={messages} onDismiss={dismissToast} />;
}
