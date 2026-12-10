/**
 * Stale-chunk recovery. After a client rebuild the hashed chunk names change, so an
 * already-open tab (or Electron window) 404s on its next lazy `import()`. One guarded
 * reload fetches the fresh entry bundle. The sessionStorage stamp stops a reload loop
 * when the deploy is genuinely broken.
 */

const STORAGE_KEY = "pi-dashboard:stale-chunk-reload-at";
const RELOAD_COOLDOWN_MS = 30_000;

const CHUNK_ERROR_RE =
  /Failed to fetch dynamically imported module|error loading dynamically imported module|Importing a module script failed|ChunkLoadError|Unable to preload CSS/i;

export function isChunkLoadError(error: unknown): boolean {
  const message = error instanceof Error ? `${error.name}: ${error.message}` : typeof error === "string" ? error : "";
  return CHUNK_ERROR_RE.test(message);
}

/** Reload once per cooldown window. Returns true when a reload was triggered. */
export function reloadOnceForStaleChunk(
  now: number = Date.now(),
  storage: Pick<Storage, "getItem" | "setItem"> | undefined = safeSessionStorage(),
  reload: () => void = () => window.location.reload(),
): boolean {
  try {
    const last = Number(storage?.getItem(STORAGE_KEY) ?? 0);
    if (last && now - last < RELOAD_COOLDOWN_MS) return false;
    storage?.setItem(STORAGE_KEY, String(now));
  } catch {
    // Storage unavailable: no loop guard possible, so do not auto-reload.
    return false;
  }
  reload();
  return true;
}

function safeSessionStorage(): Storage | undefined {
  try {
    return typeof sessionStorage === "undefined" ? undefined : sessionStorage;
  } catch {
    return undefined;
  }
}

/** Vite fires `vite:preloadError` when a dynamic import's chunk/CSS preload fails. */
export function installStaleChunkRecovery(target: Window = window): void {
  target.addEventListener("vite:preloadError", (event) => {
    if (reloadOnceForStaleChunk()) event.preventDefault();
  });
}
