/** Value shapes the core checks in code, because no schema may carry a regex (spec "Core invariants in code"). */

export const EXTERNAL_KEY = /^[A-Z][A-Z0-9_]*-[1-9][0-9]{0,14}$/;
export const LOCAL_KEY = /^[A-Z][A-Z0-9]*-[1-9][0-9]{0,14}$/;
export const KEY_PREFIX = /^[A-Z][A-Z0-9]*$/;
export const EVENT_ID = /^[0-9A-HJKMNP-TV-Z]{6}$/;
export const COMMENT_ID = /^(?:c-[1-9][0-9]{0,14}|n-[0-9A-HJKMNP-TV-Z]{6})$/;
export const ATTACHMENT_ID = /^(?:a-[0-9A-HJKMNP-TV-Z]{6}|[1-9][0-9]{0,14})$/;
export const RELATION_NAME = /^[a-z][a-z0-9_]*$/;
export const EDIT_FIELD = /^[a-z_][a-z0-9_]*$/;
export const COMMIT = /^[A-Za-z0-9._-]+@[0-9a-f]{7,40}$/;
const SESSION_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const CHANGE_PATH =
  /^(?:[a-z0-9._-]+\/)*openspec\/changes\/(?:archive\/([0-9]{4}-[0-9]{2}-[0-9]{2})-)?[a-z0-9][a-z0-9-]*$/;

export const keyPrefix = (key: string): string => key.slice(0, key.lastIndexOf("-"));

export const isSessionId = (s: string): boolean => SESSION_ID.test(s);

/** Shaped like a session id but not canonical (upper case). */
export const isMalformedSessionId = (s: string): boolean => !SESSION_ID.test(s) && SESSION_ID.test(s.toLowerCase());

export function isCalendarDate(s: string): boolean {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (!m) return false;
  const date = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === s;
}

const INSTANT = /^(\d{4}-\d{2}-\d{2})T([01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d{3})?Z$/;

/** Milliseconds of `YYYY-MM-DDTHH:MM:SS(.fff)?Z`, or `undefined` when it is no valid UTC instant. */
export function parseInstant(s: string): number | undefined {
  const m = INSTANT.exec(s);
  return m && isCalendarDate(m[1]) ? Date.parse(s) : undefined;
}

export const formatInstant = (ms: number): string => `${new Date(ms).toISOString().slice(0, 19)}Z`;
export const formatDate = (ms: number): string => new Date(ms).toISOString().slice(0, 10);

/** `undefined` when the URL is acceptable, else why not. URLs are never escaped, so markdown-breaking characters fail. */
export function urlProblem(url: string, allowHttp = false): string | undefined {
  if (!(allowHttp ? /^https?:\/\//i : /^https:\/\//i).test(url)) {
    return `must start with https://${allowHttp ? " or http://" : ""}`;
  }
  if (/[\s\p{Cc}|()[\]<>]/u.test(url)) return "contains whitespace, a control character or one of | ( ) [ ] < >";
  try {
    return new URL(url).host ? undefined : "has no host";
  } catch {
    return "does not parse";
  }
}

export function changePathProblem(path: string): string | undefined {
  const m = CHANGE_PATH.exec(path);
  if (!m) return "is no openspec/changes/<name> or openspec/changes/archive/<date>-<name> path";
  if (path.split("/").some((segment) => /^\.+$/.test(segment))) return "has a segment made only of dots";
  if (m[1] && !isCalendarDate(m[1])) return "has an archive date that is no calendar date";
  return undefined;
}
