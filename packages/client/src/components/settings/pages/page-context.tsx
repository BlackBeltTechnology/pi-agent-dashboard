/**
 * What a settings page reads from the shell: the ONE draft store (config draft + `update`,
 * registered draft sources, validity) and the live data the pages share.
 *
 *  - `useSettingsPage()`  : the controller (config may still be loading → `config` is `null`).
 *  - `useConfigPage()`    : same, with `config` / `original` non-null; only for pages whose
 *                           registry entry has `needsConfig: true` (the shell shows a skeleton /
 *                           error until the config is there, so these hooks never see `null`).
 *  - `PageActions`        : portals a page-level primary action into the page header, right of the
 *                           title (at most one primary button per page).
 *
 * A page edits the draft with `update((c) => { c.key = value })`; anything that is not part of
 * `GET/PUT /api/config` registers a draft source with `useSettingsDraftSource({ id, page, isDirty,
 * commit, reset })` (runtime). An editor that cannot save reports why through `useSettingsInvalid`.
 * See change: redesign-settings-ux-and-onboarding (tasks 8.2, 8.7).
 */
import { createContext, type ReactNode, useContext, useEffect } from "react";
import { createPortal } from "react-dom";
import type { Config } from "../settings-config.js";
import type { useSettingsController } from "../settings-controller.js";

export type SettingsController = ReturnType<typeof useSettingsController>;
export type ConfigController = SettingsController & { config: Config; original: Config };

const PageCtx = createContext<SettingsController | null>(null);
export const SettingsPageProvider = PageCtx.Provider;

export function useSettingsPage(): SettingsController {
  const ctx = useContext(PageCtx);
  if (!ctx) throw new Error("useSettingsPage: no settings shell above this page");
  return ctx;
}

/** The shell's controller, or `null` outside Settings (e.g. Folder settings, which has no shell Save bar). */
export function useOptionalSettingsPage(): SettingsController | null {
  return useContext(PageCtx);
}

export function useConfigPage(): ConfigController {
  const ctx = useSettingsPage();
  if (!ctx.config || !ctx.original) throw new Error("useConfigPage: config not loaded (page registry needsConfig is false?)");
  return ctx as ConfigController;
}

/** The header element pages portal their primary action into (set by the shell). */
export const PageActionsSlot = createContext<HTMLElement | null>(null);

export function PageActions({ children }: { children: ReactNode }) {
  const slot = useContext(PageActionsSlot);
  return slot ? createPortal(children, slot) : null;
}

/**
 * Report that an editor holds content that cannot be saved (invalid JSON, a failed parse). While
 * `reason` is a string the Save bar disables Save and names it; `null` clears it. Cleans up on unmount.
 */
export function useSettingsInvalid(id: string, reason: string | null): void {
  // No shell above (a standalone editor mount, e.g. in a test): nothing to block, so no-op instead of throwing.
  const setFieldInvalid = useContext(PageCtx)?.setFieldInvalid;
  useEffect(() => {
    if (!setFieldInvalid) return;
    setFieldInvalid(id, reason);
    return () => setFieldInvalid(id, null);
  }, [id, reason, setFieldInvalid]);
}
