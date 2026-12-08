/**
 * Stubs for the DirectoryService event-loop attribution tests (`directory-service-eventloop-turns.test.ts` +
 * its budget sibling). `vi.mock` blocks are per-file and stay in each test file.
 * See change: attribute-openspec-poll-eventloop-stalls; migrate-budget-assertions.
 */
import type { DashboardSession } from "@blackbelt-technology/pi-dashboard-shared/types.js";
import { vi } from "vitest";
import type { PreferencesStore } from "../../persistence/preferences-store.js";
import type { SessionManager } from "../../session/memory-session-manager.js";

export function createMockPrefs(pinned: string[]): PreferencesStore {
  return {
    getPinnedDirectories: () => pinned,
    getSessionOrder: () => ({}),
    setSessionOrder: vi.fn(),
    setPinnedDirectories: vi.fn(),
    pinDirectory: vi.fn(),
    unpinDirectory: vi.fn(),
    reorderPinnedDirs: vi.fn(),
    getFavoriteModels: vi.fn(() => []),
    setFavoriteModels: vi.fn(),
    addFavoriteModel: vi.fn(),
    removeFavoriteModel: vi.fn(),
    getWorkspaces: vi.fn(() => []),
    flush: vi.fn(),
    dispose: vi.fn(),
  } as unknown as PreferencesStore;
}

export function createMockSessions(): SessionManager {
  return {
    register: vi.fn(),
    restore: vi.fn(),
    unregister: vi.fn(),
    update: vi.fn(),
    get: () => undefined,
    listActive: () => [],
    listAll: () => [] as DashboardSession[],
  } as unknown as SessionManager;
}

export function createStubWatcher() {
  const attached = new Set<string>();
  return {
    attach: (cwd: string) => { const had = attached.has(cwd); attached.add(cwd); return !had; },
    detach: (cwd: string) => { attached.delete(cwd); },
    detachAll: () => { attached.clear(); },
    size: () => attached.size,
    set onChange(_cb: (cwd: string) => void) { /* unused */ },
  };
}
