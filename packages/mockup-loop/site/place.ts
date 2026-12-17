// GENERIC reviewer place across a reload (pure decisions, framework-free). The shell saves `{href, mock, y, at}` in
// per-tab session storage on `pagehide` / `vite:beforeFullReload` and restores `y` on the next boot when the record is
// for the same href (the optimizer-recovery `__mock_retry` marker stripped), for the shown mock and under 10 min old.
// With no hash the shown mock is pinned into the URL, so a newer mock never switches the view.
// See change: fix-mock-site-stability (design D4).

export interface Place { href: string; mock: string; y: number; at: number }

export const PLACE_KEY = "mk-place";
export const PLACE_TTL_MS = 10 * 60_000;
const RETRY = "__mock_retry";

/** `href` without the `__mock_retry` marker; origin dropped (records are per tab and per site). */
export function normalizeHref(href: string): string {
  const u = new URL(href, "http://mk.invalid");
  u.searchParams.delete(RETRY);
  return `${u.pathname}${u.search}${u.hash}`;
}

/** A stored record, or null when absent or malformed. */
export function parsePlace(raw: string | null): Place | null {
  if (!raw) return null;
  try {
    const p = JSON.parse(raw) as Partial<Place>;
    return typeof p.href === "string" && typeof p.mock === "string" && Number.isFinite(p.y) && Number.isFinite(p.at)
      ? { href: p.href, mock: p.mock, y: p.y as number, at: p.at as number } : null;
  } catch { return null; }
}

/** The scroll position to restore, or null (no record, another href or mock, expired). */
export function restoreY(rec: Place | null, href: string, shown: string | undefined, now: number): number | null {
  if (!rec || rec.mock !== shown || now - rec.at > PLACE_TTL_MS) return null;
  return normalizeHref(rec.href) === normalizeHref(href) ? rec.y : null;
}

/** The hash to pin (`#<shown>`) when the address has none; null otherwise or in an opaque frame. */
export function pinHash(hash: string, shown: string | undefined, opaque: boolean): string | null {
  return !hash && shown && !opaque ? `#${shown}` : null;
}
