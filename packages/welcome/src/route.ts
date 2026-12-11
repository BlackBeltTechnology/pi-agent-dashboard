/**
 * Hash routing (`#/<chapter>`). No History API: a `srcdoc` document in an opaque-origin frame has
 * no real URL to push. The selected chapter is React state (the source of truth); the hash mirrors
 * it best-effort and `hashchange` feeds it back (back button, hand-edited hash).
 * See change: add-welcome-tutorial (task 3.3).
 */
import { useCallback, useEffect, useState } from "react";

/** `#/kb-dox` → `kb-dox`; anything else → `null`. */
export function chapterFromHash(hash: string): string | null {
  const m = /^#\/([^/?#]+)/.exec(hash);
  if (!m) return null;
  try {
    return decodeURIComponent(m[1] as string);
  } catch {
    return null;
  }
}

/** Selected chapter id (falls back to the first of `ids`) and a setter. */
export function useChapterRoute(ids: readonly string[]): [string, (id: string) => void] {
  const [raw, setRaw] = useState<string | null>(() => chapterFromHash(window.location.hash));

  useEffect(() => {
    const onHash = () => setRaw(chapterFromHash(window.location.hash));
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);

  const go = useCallback((id: string) => {
    setRaw(id);
    try {
      window.location.hash = `/${id}`;
    } catch {
      // Hash writes can be refused in unusual embeddings; the state above still navigates.
    }
  }, []);

  const current = raw !== null && ids.includes(raw) ? raw : (ids[0] as string);
  return [current, go];
}

/** True while the hidden specimen gallery (`#/specimens`) is the current hash route. */
export function useGalleryRoute(): boolean {
  const [on, setOn] = useState(() => chapterFromHash(window.location.hash) === "specimens");
  useEffect(() => {
    const onHash = () => setOn(chapterFromHash(window.location.hash) === "specimens");
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);
  return on;
}
