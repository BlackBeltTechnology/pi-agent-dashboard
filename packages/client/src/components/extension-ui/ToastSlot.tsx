/**
 * Phase-2 slot: toast.
 *
 * Feeds the currently-active toast descriptors across all sessions into the
 * shared notification stack (renders no DOM of its own). Behavior:
 *
 *   - No deduplication. Each `toast` descriptor is shown until either its
 *     `payload.durationMs` timer expires or the user dismisses it.
 *   - Auto-dismiss timer: `payload.durationMs` ms (default 5000; `0` = sticky).
 *   - Display cap: the 5 NEWEST toasts are pushed; older ones are withdrawn.
 *     Cache is unaffected; the cap is purely a render-time concern.
 *   - A descriptor whose text or level changes under the same id shows as a new toast.
 *
 * See changes: add-extension-ui-decorations (design.md §6), addons-queue-strip-and-result-banners,
 * centralize-notification-center (D2).
 */

import type { DashboardSession, DecoratorDescriptor } from "@blackbelt-technology/pi-dashboard-shared/types.js";
import { useEffect, useMemo, useRef, useState } from "react";
import { notificationStack } from "../../lib/state/notification-stack.js";
import type { ToastVariant } from "../primitives/Toast.js";

const DISPLAY_CAP = 5;
const DEFAULT_DURATION_MS = 5000;
const OWNER = "plugin-toast";

interface ToastEntry {
  /** Session, descriptor (`${kind}:${namespace}:${id}`), level and text: a changed text is a new toast. */
  key: string;
  /** First-seen timestamp (drives FIFO eviction). */
  seenAt: number;
  level: "info" | "success" | "warn" | "error";
  message: string;
  durationMs: number;
}

/**
 * Protocol `level` names bridge onto the `ToastVariant` / --severity-* tokens. The protocol keeps
 * `warn` (shared/types.ts); the token is `warning`, so `warn` maps explicitly (there is no
 * `warn`-spelled severity token). See changes: unify-message-severity-colors (D5b),
 * addons-queue-strip-and-result-banners.
 */
function levelVariant(level: ToastEntry["level"]): ToastVariant {
  return level === "warn" ? "warning" : level;
}

/**
 * ToastSlot — mount once at the App root; reads decorators across all
 * subscribed sessions.
 */
export function ToastSlot({ sessions }: { sessions: Map<string, DashboardSession> | DashboardSession[] }) {
  // Flatten incoming toast descriptors across all sessions.
  const incoming = useMemo<ToastEntry[]>(() => {
    const list: ToastEntry[] = [];
    const sessionList: DashboardSession[] = sessions instanceof Map ? Array.from(sessions.values()) : sessions;
    const now = Date.now();
    for (const s of sessionList) {
      if (!s.uiDecorators) continue;
      for (const [k, d] of Object.entries(s.uiDecorators)) {
        if (d.kind !== "toast") continue;
        const td = d as Extract<DecoratorDescriptor, { kind: "toast" }>;
        list.push({
          key: JSON.stringify([s.id, k, td.payload.level, td.payload.message]),
          seenAt: now,
          level: td.payload.level,
          message: td.payload.message,
          durationMs: typeof td.payload.durationMs === "number" ? td.payload.durationMs : DEFAULT_DURATION_MS,
        });
      }
    }
    return list;
  }, [sessions]);

  // Active set merges seen-time across renders so FIFO eviction is stable.
  const [active, setActive] = useState<ToastEntry[]>([]);
  const [dismissed, setDismissed] = useState<Set<string>>(() => new Set());

  useEffect(() => {
    setActive((prev) => {
      const prevByKey = new Map(prev.map((t) => [t.key, t]));
      const merged: ToastEntry[] = [];
      for (const t of incoming) {
        if (dismissed.has(t.key)) continue;
        const existing = prevByKey.get(t.key);
        merged.push(existing ? { ...t, seenAt: existing.seenAt } : t);
      }
      return merged;
    });
  }, [incoming, dismissed]);

  // The display cap keeps the 5 NEWEST toasts (oldest evicted first).
  const visible = [...active].sort((a, b) => a.seenAt - b.seenAt).slice(-DISPLAY_CAP);

  const handleDismiss = (key: string) => {
    setDismissed((prev) => {
      if (prev.has(key)) return prev;
      const next = new Set(prev);
      next.add(key);
      return next;
    });
  };
  const latestDismiss = useRef(handleDismiss);
  latestDismiss.current = handleDismiss;

  // Mirror the visible set into the notification stack: each toast is pushed UNKEYED (no dedupe,
  // so identical messages stay two banners); the stack owns the timer and the ×.
  const pushed = useRef(new Map<string, number>());
  useEffect(() => {
    const live = new Set(visible.map((t) => t.key));
    for (const t of visible) {
      if (pushed.current.has(t.key)) continue;
      const id = notificationStack.push({
        owner: OWNER,
        variant: levelVariant(t.level),
        text: t.message,
        durationMs: t.durationMs,
        // The server keeps these descriptors and sends them again after a reload.
        recordKey: t.key,
        onDismiss: () => latestDismiss.current(t.key),
      });
      pushed.current.set(t.key, id);
    }
    for (const [key, id] of [...pushed.current]) {
      if (live.has(key)) continue;
      pushed.current.delete(key);
      notificationStack.removeById(id);
    }
  }, [visible.map((t) => t.key).join("|")]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const map = pushed.current;
    return () => {
      map.clear();
      notificationStack.removeOwner(OWNER);
    };
  }, []);

  return null;
}
