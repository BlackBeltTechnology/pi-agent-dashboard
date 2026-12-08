/**
 * Run a pending search-result jump once its page is the open one. The page may mount lazily, so
 * the field is retried every 50 ms for up to 3 s; then the jump is dropped (the page stays open).
 * Keyed on the page so a navigation held back by the add-on unsaved-changes guard jumps only after
 * the user confirms it. See change: redesign-settings-ux-and-onboarding (tasks 9.2).
 */
import { useEffect } from "react";
import { jumpToField } from "./field-jump.js";
import type { FieldTarget } from "./settings-search.js";

export interface PendingJump {
  /** Rail key of the page the field lives on (`pageId` or `plugins/<id>`). */
  pageKey: string;
  field: FieldTarget;
}

const RETRY_MS = 50;
const GIVE_UP_MS = 3000;

export function useFieldJump(jump: PendingJump | null, activeKey: string, done: () => void): void {
  useEffect(() => {
    if (!jump || jump.pageKey !== activeKey) return;
    let tries = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const attempt = () => {
      if (jumpToField(jump.field) || ++tries * RETRY_MS >= GIVE_UP_MS) {
        done();
        return;
      }
      timer = setTimeout(attempt, RETRY_MS);
    };
    attempt();
    return () => {
      if (timer) clearTimeout(timer);
    };
  }, [jump, activeKey, done]);
}
