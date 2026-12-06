/**
 * Data hooks shared by the Folder access sections: the grant entries (`GET /api/access/grants`) and
 * the prompts view (`GET /api/access/prompts`: pending, verdicts, refusals, YOLO). Both refetch on a
 * slow poll; the prompts view also refetches when the dialog queue changes and publishes its `yolo`
 * block to the shared `yoloStatus` store so every indicator agrees with this page.
 * See change: redesign-settings-ux-and-onboarding (task 13.4, mock 2026-12-01-settings-folder-access).
 */
import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { fetchAccessSnapshot } from "../../../lib/access-grants/access-grants-api.js";
import type { AccessEntry } from "../../../lib/access-grants/access-grants-types.js";
import { fetchAccessPrompts } from "../../../lib/access-grants/access-prompts-api.js";
import type { AccessPromptsView } from "../../../lib/access-grants/access-prompts-types.js";
import { aggregateAccessEntries } from "../../../lib/access-grants/aggregate-access-entries.js";
import { grantPromptStore } from "../../../lib/access-grants/grant-prompt-store.js";
import { yoloStatus } from "../../../lib/access-grants/yolo-status.js";

const POLL_MS = 10_000;

/** Every grant entry across the stores; `reload` refetches (after a revoke). */
export function useAccessEntries(): { entries: AccessEntry[] | null; error: string | null; reload: () => Promise<void> } {
  const [entries, setEntries] = useState<AccessEntry[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const reload = useCallback(async () => {
    try {
      const res = await fetchAccessSnapshot();
      if (res.ok && res.snapshot) {
        setEntries(aggregateAccessEntries(res.snapshot));
        setError(null);
      } else {
        setError(res.error ?? `HTTP ${res.status}`);
      }
    } catch (err) {
      setError(String((err as Error)?.message ?? err));
    }
  }, []);
  useEffect(() => {
    void reload();
    const id = setInterval(() => void reload(), POLL_MS);
    return () => clearInterval(id);
  }, [reload]);
  return { entries, error, reload };
}

/** The prompts view (pending, verdicts, refusals, YOLO, blockers); `reload` refetches after an answer. */
export function usePromptsView(): { view: AccessPromptsView | null; error: string | null; reload: () => Promise<void> } {
  const version = useSyncExternalStore(grantPromptStore.subscribe, grantPromptStore.getVersion);
  const [view, setView] = useState<AccessPromptsView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const reload = useCallback(async () => {
    try {
      const res = await fetchAccessPrompts();
      if (res.ok && res.data) {
        setView(res.data);
        yoloStatus.publish(res.data.yolo);
        setError(null);
      } else {
        setError(res.error ?? `HTTP ${res.status}`);
      }
    } catch (err) {
      setError(String((err as Error)?.message ?? err));
    }
  }, []);
  // biome-ignore lint/correctness/useExhaustiveDependencies: `version` is the refetch trigger
  useEffect(() => {
    void reload();
  }, [reload, version]);
  useEffect(() => {
    const id = setInterval(() => void reload(), POLL_MS);
    return () => clearInterval(id);
  }, [reload]);
  return { view, error, reload };
}

/** `~`-shortened path for display. */
export function shortPath(p: string): string {
  return p.replace(/^(\/Users|\/home)\/[^/]+/, "~").replace(/^[A-Za-z]:\\Users\\[^\\]+/, "~");
}

/** Leaf name of a path. */
export function leafName(p: string): string {
  const parts = p.replace(/[\\/]+$/, "").split(/[\\/]/);
  return parts[parts.length - 1] || p;
}

/** True when `cwd` equals `root` or lies inside it (component-wise). */
export function pathCovers(root: string, cwd: string): boolean {
  const a = root.replace(/[\\/]+$/, "");
  return cwd === a || cwd.startsWith(`${a}/`) || cwd.startsWith(`${a}\\`);
}
