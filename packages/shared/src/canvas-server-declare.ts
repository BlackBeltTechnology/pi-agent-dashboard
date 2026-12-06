/**
 * Shape rules for a bridge-announced server (`canvas_server_declare`), shared by BOTH halves so they cannot drift:
 * the bridge validates before it sends, the server re-validates before it surfaces a chip. Pure, no I/O.
 * See change: enable-remote-preview-origins-by-default (D5).
 */

/** Longest announced URL path. */
export const ANNOUNCED_PATH_MAX = 256;
/** Longest announced chip title (longer titles are cut, not refused). */
export const ANNOUNCED_TITLE_MAX = 80;

const isControl = (ch: string): boolean => {
  const c = ch.charCodeAt(0);
  return c < 0x20 || c === 0x7f;
};
const hasControl = (s: string): boolean => [...s].some(isControl);

/** An integer TCP port, 1–65535. */
export function isValidAnnouncedPort(port: unknown): port is number {
  return typeof port === "number" && Number.isInteger(port) && port >= 1 && port <= 65535;
}

/** A URL path: starts with `/`, ≤ 256 chars, no `?` / `#`, no control characters, no `..`. */
export function isValidAnnouncedPath(path: unknown): path is string {
  return (
    typeof path === "string" &&
    path.startsWith("/") &&
    path.length <= ANNOUNCED_PATH_MAX &&
    !path.includes("?") &&
    !path.includes("#") &&
    !path.includes("..") &&
    !hasControl(path)
  );
}

/** A display title: a non-empty string with control characters removed, cut to {@link ANNOUNCED_TITLE_MAX}; else `undefined`. */
export function sanitizeAnnouncedTitle(title: unknown): string | undefined {
  if (typeof title !== "string") return undefined;
  const t = [...title].map((ch) => (isControl(ch) ? " " : ch)).join("").trim().slice(0, ANNOUNCED_TITLE_MAX);
  return t || undefined;
}
