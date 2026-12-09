/**
 * Settings draft registry — lets settings sections (built-in AND plugin)
 * buffer edits and commit them through the host Settings panel's single
 * "Save" action instead of autosaving on every change.
 *
 * A section calls `useSettingsDraftSource({ id, page, isDirty, commit, reset })`.
 * The host (SettingsPanel) provides the registry, aggregates dirtiness across
 * every registered source for the Save Bar + per-page dirty dots, and invokes
 * each dirty source's `commit` on Save / `reset` on Discard.
 *
 * Sections that do NOT call the hook keep their own autosave behavior and are
 * simply absent from the dirty set (coexist + flag). The provider is optional:
 * when no provider is mounted the hook is a no-op so sections render unchanged
 * outside the Settings panel.
 *
 * See change: unify-settings-save-contract.
 */
import type React from "react";
import { createContext, useContext, useEffect, useRef } from "react";

/** A buffered settings source contributing to the unified Save. */
export interface SettingsDraftSource {
  /** Stable unique id (e.g. "display-prefs", "plugin:roles"). */
  id: string;
  /**
   * Settings page id this source lives on (for per-page dirty dots).
   *
   * Optional: a source registered from inside a plugin settings page has its
   * page assigned by the host (`plugins/<pluginId>`), so plugins omit it.
   * See change: plugin-settings-pages (design D5).
   */
  page?: string;
  /** True when the source has unsaved edits. */
  isDirty: boolean;
  /** Persist the source's draft. MUST reject on failure (kept dirty + retry). */
  commit: () => Promise<void>;
  /** Revert the source's draft to its loaded baseline. */
  reset: () => void;
  /**
   * Label of the Save bar's action while this is the ONLY dirty source (e.g. "Save and reindex"); the bar
   * reads plain "Save" as soon as another source or the config draft is dirty too.
   * See change: redesign-kb-folder-page-and-stale-resolver.
   */
  saveLabel?: string;
}

/** Stored form held by the host: dirty flag + stable delegating callbacks. */
export interface RegisteredSource {
  page: string;
  isDirty: boolean;
  commit: () => Promise<void>;
  reset: () => void;
  saveLabel?: string;
}

/**
 * The Save bar action label for the registered sources: the `saveLabel` of the single dirty source,
 * or `undefined` (plain "Save") when none, several, or a label-less source is dirty.
 * See change: redesign-kb-folder-page-and-stale-resolver.
 */
export function resolveSaveLabel(sources: Iterable<RegisteredSource>): string | undefined {
  const dirty = [...sources].filter((s) => s.isDirty);
  return dirty.length === 1 ? dirty[0].saveLabel : undefined;
}

export interface SettingsDraftRegistry {
  /** Insert or update a source by id. */
  upsert: (id: string, source: RegisteredSource) => void;
  /** Remove a source by id (on unmount). */
  remove: (id: string) => void;
}

const SettingsDraftContext = createContext<SettingsDraftRegistry | null>(null);

/**
 * Owning plugin id for the settings page currently mounted, or `null` outside
 * one. `PluginSettingsPage` provides it; `useSettingsDraftSource` reads it to
 * file every source registered beneath that page under `plugins/<id>`.
 *
 * The rewrite MUST live in the hook, not in the registry: `draftRegistry` is a
 * `useMemo`'d closure created in `SettingsPanel` scope, above where the plugin
 * page mounts, so it cannot read a descendant's context.
 * See change: plugin-settings-pages (design D5).
 */
const PluginSettingsPageContext = createContext<string | null>(null);

/**
 * Page id for sources registered beneath a plugin's Folder settings page (`addon/<pluginId>`), or `null`
 * outside one. Provided by the host's `FolderSettingsPageProvider`; read by `useSettingsDraftSource`.
 * See change: redesign-kb-folder-page-and-stale-resolver.
 */
const FolderSettingsPageContext = createContext<string | null>(null);

/** Host frame of a `folder-settings-page` claim: files every draft source beneath it under `addon/<pluginId>`. */
export function FolderSettingsPageProvider({
  pluginId,
  children,
}: {
  pluginId: string;
  children: React.ReactNode;
}) {
  return (
    <FolderSettingsPageContext.Provider value={`addon/${pluginId}`}>
      {children}
    </FolderSettingsPageContext.Provider>
  );
}

export function PluginSettingsPageProvider({
  pluginId,
  children,
}: {
  pluginId: string;
  children: React.ReactNode;
}) {
  return (
    <PluginSettingsPageContext.Provider value={pluginId}>
      {children}
    </PluginSettingsPageContext.Provider>
  );
}

/** The plugin id owning the settings page this subtree renders in, if any. */
export function usePluginSettingsPageId(): string | null {
  return useContext(PluginSettingsPageContext);
}

export function SettingsDraftProvider({
  registry,
  children,
}: {
  registry: SettingsDraftRegistry;
  children: React.ReactNode;
}) {
  return (
    <SettingsDraftContext.Provider value={registry}>
      {children}
    </SettingsDraftContext.Provider>
  );
}

/**
 * Register a settings source with the host's unified-Save registry.
 *
 * `commit`/`reset` are captured in refs so the host always calls the latest
 * closures without forcing a re-register every render. Re-registration fires
 * only when `id`, `page`, or `isDirty` change. No-op when no provider mounted.
 */
export function useSettingsDraftSource(source: SettingsDraftSource): void {
  const registry = useContext(SettingsDraftContext);
  const hostPluginId = useContext(PluginSettingsPageContext);
  const folderPage = useContext(FolderSettingsPageContext);
  const commitRef = useRef(source.commit);
  const resetRef = useRef(source.reset);
  commitRef.current = source.commit;
  resetRef.current = source.reset;

  const { id, isDirty, saveLabel } = source;
  // Host override: inside a plugin settings page the host owns the page id, so
  // a plugin cannot point its dirty dot at a page its settings do not appear on
  // (design D5). Outside one, the source's own `page` stands.
  const page = folderPage ?? (hostPluginId ? `plugins/${hostPluginId}` : (source.page ?? "general"));

  useEffect(() => {
    if (!registry) return;
    registry.upsert(id, {
      page,
      isDirty,
      commit: () => commitRef.current(),
      reset: () => resetRef.current(),
      ...(saveLabel ? { saveLabel } : {}),
    });
  }, [registry, id, page, isDirty, saveLabel]);

  useEffect(() => {
    if (!registry) return;
    return () => registry.remove(id);
  }, [registry, id]);
}
