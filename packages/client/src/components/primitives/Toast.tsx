import { useCallback, useEffect, useRef, useState } from "react";
import { notificationStack } from "../../lib/state/notification-stack.js";

/** Canonical toast severity vocabulary. Single source of truth: other
 *  consumers (`useAsyncAction`, `useMessageHandler`) re-reference this type
 *  rather than redeclaring it. See change: unify-message-severity-colors. */
export type ToastVariant =
  | "error"
  | "warning"
  | "success"
  | "info"
  | "neutral";

/** Optional action affordance rendered as a button inside a toast. */
export interface ToastAction {
  label: string;
  onClick: () => void;
}

export interface ToastMessage {
  id: number;
  text: string;
  /** Defaults to "neutral" (subdued, no severity) when omitted. */
  variant?: ToastVariant;
  /** Optional action button (e.g. Retry). Renders when present. */
  action?: ToastAction;
  /** When true, the toast does not auto-dismiss (stays until acted on /
   *  manually closed). Defaults false → the current ~3s auto-dismiss. */
  noAutoDismiss?: boolean;
  /** Optional stable key so a caller can withdraw/replace this toast later. */
  key?: string;
}

let nextId = 0;

/** Auto-dismiss delay of a `<Toast>` message that does not set `noAutoDismiss`. */
const TOAST_DURATION_MS = 3000;

let nextOwner = 0;
const keyOf = (m: ToastMessage) => m.key ?? `id:${m.id}`;

/**
 * Pass-through to the notification stack: renders no DOM. Mirrors `messages` into the
 * `notificationStack` store under a per-instance owner, routes × / timeout to `onDismiss`, and
 * withdraws its entries on unmount. The one floating column is `NotificationStackHost`.
 * See change: addons-queue-strip-and-result-banners (D5).
 */
export function Toast({ messages, onDismiss, record }: {
  messages: ToastMessage[];
  onDismiss: (id: number) => void;
  /** `false`: these messages mirror live state and are not kept in Recent. */
  record?: boolean;
}) {
  const owner = useRef<string>("");
  if (!owner.current) owner.current = `toast:${nextOwner++}`;
  const latest = useRef({ messages, onDismiss });
  latest.current = { messages, onDismiss };
  const pushed = useRef(new Map<string, string>());

  useEffect(() => {
    const seen = new Set<string>();
    for (const m of messages) {
      const key = keyOf(m);
      seen.add(key);
      // `id` is in the signature: a keyed re-show with equal text still restarts the timer.
      const sig = [m.id, m.variant, m.text, m.noAutoDismiss, m.action?.label].join("\u0000");
      if (pushed.current.get(key) === sig && notificationStack.has(owner.current, key)) continue;
      pushed.current.set(key, sig);
      notificationStack.push({
        owner: owner.current,
        key,
        variant: m.variant ?? "neutral",
        text: m.text,
        durationMs: m.noAutoDismiss ? 0 : TOAST_DURATION_MS,
        record,
        action: m.action
          ? { label: m.action.label, onClick: () => latest.current.messages.find((x) => keyOf(x) === key)?.action?.onClick() }
          : undefined,
        onDismiss: () => latest.current.onDismiss(m.id),
      });
    }
    for (const key of [...pushed.current.keys()]) {
      if (seen.has(key)) continue;
      pushed.current.delete(key);
      notificationStack.remove(owner.current, key);
    }
  }, [messages, record]);

  useEffect(() => {
    const o = owner.current;
    return () => {
      pushed.current.clear();
      notificationStack.removeOwner(o);
    };
  }, []);

  return null;
}

/** Hook to manage toast messages. */
export function useToast() {
  const [messages, setMessages] = useState<ToastMessage[]>([]);

  // Stable identities: callers memoize on them. See change: reduce-client-per-event-cost (D4).
  const showToast = useCallback((
    text: string,
    variant: ToastVariant = "neutral",
    opts?: { action?: ToastAction; noAutoDismiss?: boolean; key?: string },
  ) => {
    const id = nextId++;
    const next: ToastMessage = { id, text, variant, action: opts?.action, noAutoDismiss: opts?.noAutoDismiss, key: opts?.key };
    setMessages((prev) => {
      // A keyed toast replaces an earlier one with the same key in place (no stacking, keeps its position).
      const at = opts?.key ? prev.findIndex((m) => m.key === opts.key) : -1;
      if (at < 0) return [...prev, next];
      const copy = [...prev];
      copy[at] = next;
      return copy;
    });
  }, []);

  const dismissToast = useCallback((id: number) => {
    setMessages((prev) => prev.filter((m) => m.id !== id));
  }, []);

  /** Withdraw a keyed toast (e.g. when the thing it announced has settled). */
  const dismissToastByKey = useCallback((key: string) => {
    setMessages((prev) => (prev.some((m) => m.key === key) ? prev.filter((m) => m.key !== key) : prev));
  }, []);

  return { messages, showToast, dismissToast, dismissToastByKey };
}
