export const DEFAULT_MAX_RETAINED_SESSIONS = 5;
export const DEFAULT_UNSELECTED_TTL_MS = 5 * 60 * 1000;

export interface SessionEvictorOptions {
  maxRetained?: number;
  ttlMs?: number;
  isPinned: (sessionId: string) => boolean;
  onEvict: (sessionId: string) => void;
}

export interface SessionEvictor {
  setActive(sessionId: string | undefined): void;
  track(sessionId: string): void;
  sweep(): void;
  forget(sessionId: string): void;
  dispose(): void;
}

interface TrackedEntry {
  timer: ReturnType<typeof setTimeout> | null;
  expired: boolean;
}

/**
 * Tracks subscribed sessions in MRU order and evicts unselected sessions
 * when their inactivity TTL expires or when total retained exceeds `maxRetained`.
 */
export function createSessionEvictor({
  maxRetained = DEFAULT_MAX_RETAINED_SESSIONS,
  ttlMs = DEFAULT_UNSELECTED_TTL_MS,
  isPinned,
  onEvict,
}: SessionEvictorOptions): SessionEvictor {
  const tracked = new Map<string, TrackedEntry>();
  let activeId: string | undefined;

  function clearEntryTimer(entry: TrackedEntry): void {
    if (entry.timer !== null) {
      clearTimeout(entry.timer);
      entry.timer = null;
    }
  }

  function armTimer(sessionId: string, entry: TrackedEntry): void {
    clearEntryTimer(entry);
    entry.expired = false;
    entry.timer = setTimeout(() => {
      entry.timer = null;
      entry.expired = true;
      sweep();
    }, ttlMs);
  }

  function evict(sessionId: string, entry: TrackedEntry): void {
    clearEntryTimer(entry);
    tracked.delete(sessionId);
    onEvict(sessionId);
  }

  function touchMru(sessionId: string, entry: TrackedEntry): void {
    tracked.delete(sessionId);
    tracked.set(sessionId, entry);
  }

  function sweep(): void {
    for (const [id, entry] of [...tracked.entries()]) {
      if (entry.expired && !isPinned(id)) {
        evict(id, entry);
      }
    }
    const entries = [...tracked.entries()];
    const excessCount = entries.length - maxRetained;
    for (let i = 0; i < excessCount; i++) {
      const [id, entry] = entries[i];
      if (!isPinned(id)) {
        evict(id, entry);
      }
    }
  }

  function setActive(sessionId: string | undefined): void {
    if (activeId !== undefined && activeId !== sessionId) {
      const prevEntry = tracked.get(activeId);
      if (prevEntry && prevEntry.timer === null && !prevEntry.expired) {
        armTimer(activeId, prevEntry);
      }
    }
    activeId = sessionId;
    if (sessionId !== undefined) {
      const entry = tracked.get(sessionId);
      if (entry) {
        clearEntryTimer(entry);
        entry.expired = false;
        touchMru(sessionId, entry);
      }
    }
    sweep();
  }

  function track(sessionId: string): void {
    const entry = tracked.get(sessionId) ?? { timer: null, expired: false };
    touchMru(sessionId, entry);
    if (sessionId === activeId) {
      clearEntryTimer(entry);
      entry.expired = false;
    } else {
      armTimer(sessionId, entry);
    }
    sweep();
  }

  function forget(sessionId: string): void {
    const entry = tracked.get(sessionId);
    if (!entry) return;
    clearEntryTimer(entry);
    tracked.delete(sessionId);
  }

  function dispose(): void {
    for (const entry of tracked.values()) {
      clearEntryTimer(entry);
    }
    tracked.clear();
  }

  return { setActive, track, sweep, forget, dispose };
}
