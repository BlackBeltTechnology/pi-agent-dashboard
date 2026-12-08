/**
 * Shared fixtures for the DirectoryService readiness tests: a stub `PreferencesStore`, a stub
 * `SessionManager`, and real-fs project fixtures. `vi.mock` blocks are NOT shareable (they are hoisted per
 * test file), so `directory-service-readiness.test.ts` and its budget sibling each declare their own.
 * See change: add-openspec-init-affordances; migrate-budget-assertions.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { DashboardSession } from "@blackbelt-technology/pi-dashboard-shared/types.js";
import { vi } from "vitest";
import type { PreferencesStore } from "../../persistence/preferences-store.js";
import type { SessionManager } from "../../session/memory-session-manager.js";

export function makePrefs(opts: {
  pinnedDirs?: string[];
  recordedSignature?: string;
  setOpenSpecUpdateSignature?: ReturnType<typeof vi.fn>;
} = {}): PreferencesStore {
  return {
    getPinnedDirectories: () => opts.pinnedDirs ?? [],
    getSessionOrder: () => ({}),
    setSessionOrder: vi.fn(),
    setPinnedDirectories: vi.fn(),
    pinDirectory: vi.fn(),
    unpinDirectory: vi.fn(),
    reorderPinnedDirs: vi.fn(),
    getFavoriteModels: () => [],
    setFavoriteModels: vi.fn(),
    addFavoriteModel: vi.fn(),
    removeFavoriteModel: vi.fn(),
    getWorkspaces: () => [],
    createWorkspace: vi.fn(() => null),
    renameWorkspace: vi.fn(() => false),
    deleteWorkspace: vi.fn(() => false),
    setWorkspaceCollapsed: vi.fn(() => false),
    addFolderToWorkspace: vi.fn(() => false),
    removeFolderFromWorkspace: vi.fn(() => false),
    moveFolderToWorkspace: vi.fn(() => false),
    reorderWorkspaceFolders: vi.fn(),
    reorderWorkspaces: vi.fn(),
    onWorkspacesChanged: vi.fn(() => () => {}),
    flush: vi.fn(),
    getDisplayPrefs: () => undefined,
    getOpenSpecUpdateSignature: () => opts.recordedSignature,
    getAutoInitWorktreeOnSpawn: () => false,
    getAutoNameSessions: () => true,
    setAutoNameSessions: vi.fn(),
    getLiveServers: () => [],
    setLiveServers: vi.fn(),
    setAutoInitWorktreeOnSpawn: vi.fn(),
    setOpenSpecUpdateSignature: opts.setOpenSpecUpdateSignature ?? vi.fn(),
    setDisplayPrefs: vi.fn((p) => p as never),
    dispose: vi.fn(),
  } as unknown as PreferencesStore;
}

export function makeSessionMgr(sessions: DashboardSession[] = []): SessionManager {
  const map = new Map<string, DashboardSession>();
  for (const s of sessions) map.set(s.id, s);
  return {
    register: vi.fn(),
    restore: vi.fn(),
    unregister: vi.fn(),
    update: vi.fn(),
    get: (id: string) => map.get(id),
    listActive: () => Array.from(map.values()).filter((s) => s.status !== "ended"),
    listAll: () => Array.from(map.values()),
  } as unknown as SessionManager;
}

/** Real fs fixture — hasOpenspecDir comes from a genuine stat. */
export function mkProject(cwd: string, opts: { skills?: boolean; sharedSkills?: boolean } = {}): void {
  fs.mkdirSync(path.join(cwd, "openspec", "changes"), { recursive: true });
  if (opts.skills) {
    fs.mkdirSync(path.join(cwd, ".pi", "skills", "openspec-explore"), { recursive: true });
  }
  if (opts.sharedSkills) {
    fs.mkdirSync(path.join(cwd, ".agents", "skills", "openspec-explore"), { recursive: true });
  }
}
export function mkTmpRoot(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), "osx-readiness-"));
}
