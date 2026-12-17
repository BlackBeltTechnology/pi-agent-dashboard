/**
 * Test helpers: feed `package_queue_state` frames (run + offer) into the real `packageQueue` store.
 * See change: addons-queue-strip-and-result-banners.
 */
import { act } from "@testing-library/react";

type RunInput = Partial<{
  id: string;
  phase: "running" | "ended";
  endId: string | null;
  total: number;
  finished: number;
  succeeded: number;
  succeededActions: string[];
  failed: Array<{ id: string; label: string; action: string; source?: string }>;
  failedCount: number;
  current: { label: string; action: string } | null;
}>;

export function makeRun(over: RunInput = {}) {
  const failed = over.failed ?? [];
  return {
    id: "run-1",
    phase: "ended" as const,
    endId: over.phase === "running" ? null : "aaaaaaaa-1",
    total: 3,
    finished: 3,
    succeeded: 3,
    succeededActions: ["install"],
    failed,
    failedCount: failed.length,
    current: null,
    ...over,
  };
}

export const OFFER = { endId: "aaaaaaaa-1", packages: true, piCore: false };

/** Dispatch one `package_queue_state` frame the way `useMessageHandler` forwards it. */
export function queueFrame(run: ReturnType<typeof makeRun> | null, offer: typeof OFFER | null = null, queued: unknown[] = []) {
  act(() => {
    window.dispatchEvent(
      new CustomEvent("pi-package-event", {
        detail: { type: "package_queue_state", running: null, queued, run, reloadOffer: offer },
      }),
    );
  });
}
