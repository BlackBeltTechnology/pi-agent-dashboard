/**
 * Worker and worklet scripts cannot come from IndexedDB: the Trusted Types policy takes
 * only `/assets/` URLs. Loading one early puts it into the browser's HTTP cache (built
 * assets are immutable), so a dictation later needs no server. See change: add-dictation-plugin.
 */
const warmed = new Set<string>();

/** Run `load` once per page for `url`; a failed load may be tried again. */
export function warm(url: string, load: (url: string) => Promise<unknown>): void {
  if (warmed.has(url)) return;
  warmed.add(url);
  load(url).catch(() => warmed.delete(url));
}
