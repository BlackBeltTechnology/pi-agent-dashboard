/**
 * Entry point of the plugin toast tray: the host's `PluginContextProvider` hands `showPluginToast` to plugins as
 * `useShellToast()`; `PluginToastHost` (mounted in both layouts) registers the tray that renders them.
 * Without a mounted tray a toast is dropped (never throws). The App-level tray is separate and unchanged.
 * See change: redesign-kb-folder-page-and-stale-resolver.
 */
import type { ShellToast, ShellToastInput } from "@blackbelt-technology/dashboard-plugin-runtime";

type Sink = (toast: ShellToastInput) => void;
let sink: Sink | null = null;

/** Shows `toast` in the mounted plugin tray, if any. Stable identity: safe as a context value. */
export const showPluginToast: ShellToast = (toast) => {
  sink?.(toast);
};

/** Registers the tray that renders plugin toasts; returns an unregister that only removes THIS tray. */
export function registerPluginToastSink(next: Sink): () => void {
  sink = next;
  return () => {
    if (sink === next) sink = null;
  };
}
