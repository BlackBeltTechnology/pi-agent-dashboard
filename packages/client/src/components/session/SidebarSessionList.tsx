/**
 * Render boundary between `App` and `SessionList`. `App` re-renders on every
 * streamed frame and rebuilds inline handlers and per-session collections; this
 * wrapper gives `SessionList` stable ones, so `React.memo` skips the list and
 * its cards unless something they show changed.
 *
 * - Handler props become proxies that call the latest handler. None of them is
 *   called during render; a new one must not be either.
 * - `Map`/`Set` props keep their previous reference while the contents are equal.
 * - Every other prop must be stable at the call site.
 *
 * See change: reduce-client-per-event-cost (D4).
 */
import { type ComponentProps, memo, useRef } from "react";
import { SessionList } from "./SessionList.js";

type SessionListProps = ComponentProps<typeof SessionList>;
type AnyProps = Record<string, unknown>;
type Handler = (...args: unknown[]) => unknown;

const MemoSessionList = memo(SessionList);

/** Containers compared below a prop: map → array or record → record. */
const EQUAL_DEPTH = 3;

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && Object.getPrototypeOf(value) === Object.prototype;
}

/** Structural equality down to `depth` nested containers, by reference below that. */
function equalTo(a: unknown, b: unknown, depth: number): boolean {
  if (Object.is(a, b)) return true;
  if (depth === 0) return false;
  if (a instanceof Map && b instanceof Map) {
    return a.size === b.size && [...a].every(([key, value]) => b.has(key) && equalTo(value, b.get(key), depth - 1));
  }
  if (a instanceof Set && b instanceof Set) {
    return a.size === b.size && [...a].every((value) => b.has(value));
  }
  if (Array.isArray(a) && Array.isArray(b)) {
    return a.length === b.length && a.every((value, i) => equalTo(value, b[i], depth - 1));
  }
  if (isPlainObject(a) && isPlainObject(b)) {
    const keys = Object.keys(a);
    return keys.length === Object.keys(b).length && keys.every((key) => key in b && equalTo(a[key], b[key], depth - 1));
  }
  return false;
}

export function SidebarSessionList(props: SessionListProps) {
  const latest = useRef<AnyProps>({});
  latest.current = props as unknown as AnyProps;
  const proxies = useRef(new Map<string, Handler>());
  const previous = useRef<AnyProps>({});

  const stable: AnyProps = {};
  for (const [name, value] of Object.entries(latest.current)) {
    if (typeof value === "function") {
      let proxy = proxies.current.get(name);
      if (!proxy) {
        proxy = (...args) => (latest.current[name] as Handler | undefined)?.(...args);
        proxies.current.set(name, proxy);
      }
      stable[name] = proxy;
    } else if (value instanceof Map || value instanceof Set) {
      stable[name] = equalTo(previous.current[name], value, EQUAL_DEPTH) ? previous.current[name] : value;
    } else {
      stable[name] = value;
    }
  }
  previous.current = stable;
  return <MemoSessionList {...(stable as unknown as SessionListProps)} />;
}
