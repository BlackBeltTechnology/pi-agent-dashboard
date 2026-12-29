import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { isNotifyRowVisible } from "@blackbelt-technology/pi-dashboard-shared/display-prefs.js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createPreferencesStore } from "../persistence/preferences-store.js";
import { safeRealpathSync } from "../resolve-path.js";

// Mock resolve-path to be a no-op (no symlink resolution in tests). The
// `vi.fn` wrapper lets the collapsedFolders suite assert the realpath helper is
// NOT invoked for collapsed paths (design D3 invariant).
vi.mock("../resolve-path.js", () => ({
  safeRealpathSync: vi.fn((p: string) => p),
}));

// Canonical host-platform absolute paths. Using raw POSIX strings like
// `/a` would normalize to `B:\a` on Windows (path.win32.resolve prepends
// the current drive), breaking assertions. These constants produce paths
// that survive `normalizePath` unchanged on their host platform.
const A_PATH = path.resolve(os.tmpdir(), "pref-a");
const B_PATH = path.resolve(os.tmpdir(), "pref-b");
const X_PATH = path.resolve(os.tmpdir(), "pref-x");

describe("preferences-store", () => {
  let tmpDir: string;
  let filePath: string;

  beforeEach(() => {
    vi.useFakeTimers();
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "pref-store-test-"));
    filePath = path.join(tmpDir, "preferences.json");
  });

  afterEach(() => {
    vi.useRealTimers();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it("should start with empty defaults when file missing", () => {
    const store = createPreferencesStore(filePath);
    expect(store.getPinnedDirectories()).toEqual([]);
    expect(store.getSessionOrder()).toEqual({});
    store.dispose();
  });

  it("should load existing preferences", () => {
    fs.writeFileSync(filePath, JSON.stringify({
      pinnedDirectories: [A_PATH, B_PATH],
      sessionOrder: { [A_PATH]: ["s1", "s2"] },
    }));
    const store = createPreferencesStore(filePath);
    expect(store.getPinnedDirectories()).toEqual([A_PATH, B_PATH]);
    expect(store.getSessionOrder()).toEqual({ [A_PATH]: ["s1", "s2"] });
    store.dispose();
  });

  // ── add-auto-session-naming ─────────────────────────────────────────
  describe("autoNameSessions", () => {
    it("defaults to true when the field is absent", () => {
      fs.writeFileSync(filePath, JSON.stringify({ pinnedDirectories: [] }));
      const store = createPreferencesStore(filePath);
      expect(store.getAutoNameSessions()).toBe(true);
      store.dispose();
    });

    it("defaults to true when the file is missing", () => {
      const store = createPreferencesStore(filePath);
      expect(store.getAutoNameSessions()).toBe(true);
      store.dispose();
    });

    it("reads a persisted false value", () => {
      fs.writeFileSync(filePath, JSON.stringify({ autoNameSessions: false }));
      const store = createPreferencesStore(filePath);
      expect(store.getAutoNameSessions()).toBe(false);
      store.dispose();
    });

    it("persists a toggled value", () => {
      const store = createPreferencesStore(filePath);
      store.setAutoNameSessions(false);
      store.flush();
      const raw = JSON.parse(fs.readFileSync(filePath, "utf-8"));
      expect(raw.autoNameSessions).toBe(false);
      store.dispose();
    });
  });

  // ── retire-anthropic-messages-bridge (test-plan #E8) ────────────────
  describe("claudeSubscriptionCompat", () => {
    it("defaults to false when the field is absent", () => {
      fs.writeFileSync(filePath, JSON.stringify({ pinnedDirectories: [] }));
      const store = createPreferencesStore(filePath);
      expect(store.getClaudeSubscriptionCompat()).toBe(false);
      store.dispose();
    });

    it("reads a persisted true value", () => {
      fs.writeFileSync(filePath, JSON.stringify({ claudeSubscriptionCompat: true }));
      const store = createPreferencesStore(filePath);
      expect(store.getClaudeSubscriptionCompat()).toBe(true);
      store.dispose();
    });

    it("treats a non-boolean value as false", () => {
      fs.writeFileSync(filePath, JSON.stringify({ claudeSubscriptionCompat: "yes" }));
      const store = createPreferencesStore(filePath);
      expect(store.getClaudeSubscriptionCompat()).toBe(false);
      store.dispose();
    });

    it("persists a toggled value", () => {
      const store = createPreferencesStore(filePath);
      store.setClaudeSubscriptionCompat(true);
      store.flush();
      const raw = JSON.parse(fs.readFileSync(filePath, "utf-8"));
      expect(raw.claudeSubscriptionCompat).toBe(true);
      store.dispose();
    });

    // ── seed-claude-compat-on-upgrade (test-plan #S1 #S2) ──────────────
    const stored = (): unknown => JSON.parse(fs.readFileSync(filePath, "utf-8")).claudeSubscriptionCompat;

    it.each([
      ["absent", undefined, true, true, true],
      ["absent", undefined, false, false, false],
      ["absent", undefined, undefined, false, undefined],
      ["absent", undefined, "none", false, undefined],
      ["non-boolean", "yes", true, true, true],
    ] as const)("S1: field %s (%s) × credential %s → reads %s, stores %s", (_label, field, cred, reads, storedValue) => {
      fs.writeFileSync(filePath, JSON.stringify(field === undefined ? { pinnedDirectories: [] } : { claudeSubscriptionCompat: field }));
      const dep = vi.fn(() => cred as boolean | undefined);
      const store = createPreferencesStore(filePath, cred === "none" ? {} : { hasAnthropicCredential: dep });
      expect(store.getClaudeSubscriptionCompat()).toBe(reads);
      store.flush();
      expect(stored()).toBe(storedValue);
      if (cred !== "none") expect(dep).toHaveBeenCalledTimes(1);
      store.dispose();
    });

    it.each([true, false])("S1: a stored %s is kept and the credential check never runs", (value) => {
      fs.writeFileSync(filePath, JSON.stringify({ claudeSubscriptionCompat: value }));
      const dep = vi.fn(() => !value);
      const store = createPreferencesStore(filePath, { hasAnthropicCredential: dep });
      expect(store.getClaudeSubscriptionCompat()).toBe(value);
      expect(dep).not.toHaveBeenCalled();
      store.dispose();
    });

    it("S2: the seed runs once; a later user choice survives a restart", () => {
      fs.writeFileSync(filePath, JSON.stringify({ pinnedDirectories: [] }));
      const first = createPreferencesStore(filePath, { hasAnthropicCredential: () => true });
      expect(first.getClaudeSubscriptionCompat()).toBe(true);
      first.setClaudeSubscriptionCompat(false);
      first.flush();
      first.dispose();
      const dep = vi.fn(() => true);
      const second = createPreferencesStore(filePath, { hasAnthropicCredential: dep });
      expect(second.getClaudeSubscriptionCompat()).toBe(false);
      expect(dep).not.toHaveBeenCalled();
      second.dispose();
    });
  });

  it("should pin and unpin directories", () => {
    const store = createPreferencesStore(filePath);
    store.pinDirectory("/a");
    store.pinDirectory("/b");
    expect(store.getPinnedDirectories()).toEqual(["/a", "/b"]);
    store.unpinDirectory("/a");
    expect(store.getPinnedDirectories()).toEqual(["/b"]);
    store.dispose();
  });

  // ── PI_DASHBOARD_PIN_DIRS first-run seeding (docker-packaging) ──────────
  describe("PI_DASHBOARD_PIN_DIRS seeding", () => {
    let prevEnv: string | undefined;
    beforeEach(() => {
      prevEnv = process.env.PI_DASHBOARD_PIN_DIRS;
    });
    afterEach(() => {
      if (prevEnv === undefined) delete process.env.PI_DASHBOARD_PIN_DIRS;
      else process.env.PI_DASHBOARD_PIN_DIRS = prevEnv;
    });

    it("seeds pinned dirs from env on first run when none persisted", () => {
      process.env.PI_DASHBOARD_PIN_DIRS = [A_PATH, B_PATH].join(path.delimiter);
      const store = createPreferencesStore(filePath);
      expect(store.getPinnedDirectories()).toEqual([A_PATH, B_PATH]);
      vi.advanceTimersByTime(1000);
      const data = JSON.parse(fs.readFileSync(filePath, "utf-8"));
      expect(data.pinnedDirectories).toEqual([A_PATH, B_PATH]);
      expect(data.pinSeeded).toBe(true);
      store.dispose();
    });

    it("ignores env when pinned dirs already persisted (UI edits win)", () => {
      fs.writeFileSync(filePath, JSON.stringify({ pinnedDirectories: [X_PATH] }));
      process.env.PI_DASHBOARD_PIN_DIRS = [A_PATH, B_PATH].join(path.delimiter);
      const store = createPreferencesStore(filePath);
      expect(store.getPinnedDirectories()).toEqual([X_PATH]);
      store.dispose();
    });

    it("does not re-seed after the user unpinned everything (pinSeeded marker)", () => {
      fs.writeFileSync(filePath, JSON.stringify({ pinnedDirectories: [], pinSeeded: true }));
      process.env.PI_DASHBOARD_PIN_DIRS = [A_PATH].join(path.delimiter);
      const store = createPreferencesStore(filePath);
      expect(store.getPinnedDirectories()).toEqual([]);
      store.dispose();
    });

    it("is a no-op when env is unset", () => {
      const store = createPreferencesStore(filePath);
      expect(store.getPinnedDirectories()).toEqual([]);
      store.dispose();
    });
  });

  // ── One-time welcome pin (add-welcome-tutorial) ─────────────────────────
  describe("welcomeSeeded one-time pin", () => {
    let welcomeDir: string;
    beforeEach(() => {
      welcomeDir = path.join(tmpDir, "welcome");
      fs.mkdirSync(welcomeDir);
    });
    const readFile = () => JSON.parse(fs.readFileSync(filePath, "utf-8"));

    it("pins the welcome dir on a fresh install and persists welcomeSeeded", () => {
      const store = createPreferencesStore(filePath, { welcomeDir });
      expect(store.getPinnedDirectories()).toEqual([welcomeDir]);
      vi.advanceTimersByTime(1000);
      expect(readFile()).toMatchObject({ pinnedDirectories: [welcomeDir], welcomeSeeded: true, pinSeeded: true });
      store.dispose();
    });

    it("appends once for an existing install that already has pinSeeded and user pins", () => {
      fs.writeFileSync(filePath, JSON.stringify({ pinnedDirectories: [X_PATH], pinSeeded: true }));
      const store = createPreferencesStore(filePath, { welcomeDir });
      expect(store.getPinnedDirectories()).toEqual([X_PATH, welcomeDir]);
      vi.advanceTimersByTime(1000);
      expect(readFile().welcomeSeeded).toBe(true);
      store.dispose();
    });

    it("is independent of PI_DASHBOARD_PIN_DIRS seeding (env pins + welcome)", () => {
      const prev = process.env.PI_DASHBOARD_PIN_DIRS;
      process.env.PI_DASHBOARD_PIN_DIRS = A_PATH;
      try {
        const store = createPreferencesStore(filePath, { welcomeDir });
        expect(store.getPinnedDirectories()).toEqual([A_PATH, welcomeDir]);
        store.dispose();
      } finally {
        if (prev === undefined) delete process.env.PI_DASHBOARD_PIN_DIRS;
        else process.env.PI_DASHBOARD_PIN_DIRS = prev;
      }
    });

    it("unpin is permanent: a restart or upgrade never re-pins", () => {
      const first = createPreferencesStore(filePath, { welcomeDir });
      first.unpinDirectory(welcomeDir);
      first.flush();
      first.dispose();
      vi.advanceTimersByTime(1000);
      const second = createPreferencesStore(filePath, { welcomeDir });
      expect(second.getPinnedDirectories()).toEqual([]);
      second.dispose();
      expect(readFile().welcomeSeeded).toBe(true);
    });

    it("does not duplicate when the welcome dir is already pinned, and still sets the flag", () => {
      fs.writeFileSync(filePath, JSON.stringify({ pinnedDirectories: [welcomeDir], pinSeeded: true }));
      const store = createPreferencesStore(filePath, { welcomeDir });
      expect(store.getPinnedDirectories()).toEqual([welcomeDir]);
      vi.advanceTimersByTime(1000);
      expect(readFile().welcomeSeeded).toBe(true);
      store.dispose();
    });

    it("leaves the flag unset when the dir is missing so a later boot retries", () => {
      const missing = path.join(tmpDir, "not-built-yet");
      const store = createPreferencesStore(filePath, { welcomeDir: missing });
      expect(store.getPinnedDirectories()).toEqual([]);
      vi.advanceTimersByTime(1000);
      expect(readFile().welcomeSeeded).toBeUndefined();
      store.dispose();
      fs.mkdirSync(missing);
      const retry = createPreferencesStore(filePath, { welcomeDir: missing });
      expect(retry.getPinnedDirectories()).toEqual([missing]);
      retry.dispose();
    });

    it("without a welcomeDir dep nothing changes", () => {
      const store = createPreferencesStore(filePath);
      expect(store.getPinnedDirectories()).toEqual([]);
      store.dispose();
    });
  });

  it("should not duplicate pinned directories", () => {
    const store = createPreferencesStore(filePath);
    store.pinDirectory("/a");
    store.pinDirectory("/a");
    expect(store.getPinnedDirectories()).toEqual(["/a"]);
    store.dispose();
  });

  it("should reorder pinned directories", () => {
    const store = createPreferencesStore(filePath);
    store.pinDirectory("/a");
    store.pinDirectory("/b");
    store.reorderPinnedDirs(["/b", "/a"]);
    expect(store.getPinnedDirectories()).toEqual(["/b", "/a"]);
    store.dispose();
  });

  it("should set and get session order", () => {
    const store = createPreferencesStore(filePath);
    store.setSessionOrder({ "/x": ["s1", "s2"] });
    expect(store.getSessionOrder()).toEqual({ "/x": ["s1", "s2"] });
    store.dispose();
  });

  it("should debounce writes", () => {
    const store = createPreferencesStore(filePath);
    store.pinDirectory("/a");
    store.pinDirectory("/b");
    // Not written yet
    expect(fs.existsSync(filePath)).toBe(false);
    vi.advanceTimersByTime(1000);
    const data = JSON.parse(fs.readFileSync(filePath, "utf-8"));
    expect(data.pinnedDirectories).toEqual(["/a", "/b"]);
    store.dispose();
  });

  // ── auto-init-worktree-on-spawn ─────────────────────────────────────────

  it("defaults autoInitWorktreeOnSpawn to false when key absent", () => {
    const store = createPreferencesStore(filePath);
    expect(store.getAutoInitWorktreeOnSpawn()).toBe(false);
    store.dispose();
  });

  it("reads autoInitWorktreeOnSpawn from an existing file", () => {
    fs.writeFileSync(filePath, JSON.stringify({ autoInitWorktreeOnSpawn: true }));
    const store = createPreferencesStore(filePath);
    expect(store.getAutoInitWorktreeOnSpawn()).toBe(true);
    store.dispose();
  });

  it("persists autoInitWorktreeOnSpawn to preferences.json", () => {
    const store = createPreferencesStore(filePath);
    store.setAutoInitWorktreeOnSpawn(true);
    store.flush();
    const data = JSON.parse(fs.readFileSync(filePath, "utf-8"));
    expect(data.autoInitWorktreeOnSpawn).toBe(true);
    store.dispose();
  });

  it("setAutoInitWorktreeOnSpawn(false) is a no-op when already false (no write)", () => {
    const store = createPreferencesStore(filePath);
    store.setAutoInitWorktreeOnSpawn(false);
    expect(fs.existsSync(filePath)).toBe(false);
    store.dispose();
  });

  it("should flush pending writes", () => {
    const store = createPreferencesStore(filePath);
    store.pinDirectory("/a");
    store.flush();
    const data = JSON.parse(fs.readFileSync(filePath, "utf-8"));
    expect(data.pinnedDirectories).toEqual(["/a"]);
    store.dispose();
  });

  // ── Normalize-on-load migration (platform-path-normalization) ───────────

  it("normalizes drifty pinned paths on load", () => {
    // Seed a file with the kinds of drift that existed pre-normalization:
    // trailing separators, `.` / `..` segments, duplicate separators. The
    // store should collapse them to canonical form on first read.
    fs.writeFileSync(filePath, JSON.stringify({
      pinnedDirectories: [
        process.platform === "win32"
          ? "C:\\Users\\me\\Dev\\"         // trailing separator
          : "/Users/me/Dev/",
        process.platform === "win32"
          ? "C:\\Users\\me\\Dev\\.\\BB"    // `.` segment
          : "/Users/me/Dev/./BB",
      ],
      sessionOrder: {},
    }));
    const store = createPreferencesStore(filePath);
    const pinned = store.getPinnedDirectories();
    expect(pinned).toHaveLength(2);
    // Expect canonical forms (trailing separator stripped, `.` resolved).
    if (process.platform === "win32") {
      expect(pinned[0]).toBe("C:\\Users\\me\\Dev");
      expect(pinned[1]).toBe("C:\\Users\\me\\Dev\\BB");
    } else {
      expect(pinned[0]).toBe("/Users/me/Dev");
      expect(pinned[1]).toBe("/Users/me/Dev/BB");
    }
    store.dispose();
  });

  it("deduplicates entries that collapse to the same canonical form", () => {
    // Two different-looking entries that normalize to the same path must
    // become one stored entry.
    const entries = process.platform === "win32"
      ? ["C:\\Users\\me", "C:\\Users\\me\\", "C:/Users/me"]
      : ["/Users/me", "/Users/me/", "/Users/./me"];
    fs.writeFileSync(filePath, JSON.stringify({
      pinnedDirectories: entries,
      sessionOrder: {},
    }));
    const store = createPreferencesStore(filePath);
    expect(store.getPinnedDirectories()).toHaveLength(1);
    store.dispose();
  });

  it("persists the normalized form back to disk on first debounce", () => {
    fs.writeFileSync(filePath, JSON.stringify({
      pinnedDirectories: [
        process.platform === "win32" ? "C:\\Users\\me\\" : "/Users/me/",
      ],
      sessionOrder: {},
    }));
    const store = createPreferencesStore(filePath);
    vi.advanceTimersByTime(1000);
    const data = JSON.parse(fs.readFileSync(filePath, "utf-8"));
    const expected = process.platform === "win32" ? "C:\\Users\\me" : "/Users/me";
    expect(data.pinnedDirectories).toEqual([expected]);
    store.dispose();
  });

  it("should not contain hiddenSessions in output", () => {
    const store = createPreferencesStore(filePath);
    store.pinDirectory("/a");
    store.flush();
    const data = JSON.parse(fs.readFileSync(filePath, "utf-8"));
    expect(data.hiddenSessions).toBeUndefined();
    store.dispose();
  });

  // ── folder-workspaces ──────────────────────────────────

  describe("workspaces", () => {
    it("defaults to empty workspaces[] when field absent", () => {
      fs.writeFileSync(filePath, JSON.stringify({
        pinnedDirectories: [A_PATH], sessionOrder: {},
      }));
      const store = createPreferencesStore(filePath);
      expect(store.getWorkspaces()).toEqual([]);
      store.dispose();
    });

    it("loads workspaces from disk preserving order, ids, name, collapsed, folders", () => {
      fs.writeFileSync(filePath, JSON.stringify({
        pinnedDirectories: [], sessionOrder: {},
        workspaces: [
          { id: "ws_1", name: "a", collapsed: false, folders: [A_PATH] },
          { id: "ws_2", name: "b", collapsed: true, folders: [] },
        ],
      }));
      const store = createPreferencesStore(filePath);
      const got = store.getWorkspaces();
      expect(got).toHaveLength(2);
      expect(got[0]).toMatchObject({ id: "ws_1", name: "a", collapsed: false, folders: [A_PATH] });
      expect(got[1]).toMatchObject({ id: "ws_2", name: "b", collapsed: true, folders: [] });
      store.dispose();
    });

    it("createWorkspace generates ws_<uuid> id and trims name; rejects empty", () => {
      const store = createPreferencesStore(filePath);
      expect(store.createWorkspace("")).toBeNull();
      expect(store.createWorkspace("   ")).toBeNull();
      const w = store.createWorkspace("  client-work  ");
      expect(w).not.toBeNull();
      expect(w!.id).toMatch(/^ws_[0-9a-f-]{36}$/);
      expect(w!.name).toBe("client-work");
      expect(w!.collapsed).toBe(false);
      expect(w!.folders).toEqual([]);
      store.dispose();
    });

    it("createWorkspace rejects names longer than 80 chars", () => {
      const store = createPreferencesStore(filePath);
      expect(store.createWorkspace("x".repeat(81))).toBeNull();
      expect(store.createWorkspace("x".repeat(80))).not.toBeNull();
      store.dispose();
    });

    it("allows duplicate workspace names", () => {
      const store = createPreferencesStore(filePath);
      const a = store.createWorkspace("scratch");
      const b = store.createWorkspace("scratch");
      expect(a).not.toBeNull();
      expect(b).not.toBeNull();
      expect(a!.id).not.toBe(b!.id);
      expect(store.getWorkspaces()).toHaveLength(2);
      store.dispose();
    });

    it("renameWorkspace returns false on unknown id and on empty name", () => {
      const store = createPreferencesStore(filePath);
      const w = store.createWorkspace("a")!;
      expect(store.renameWorkspace("missing", "x")).toBe(false);
      expect(store.renameWorkspace(w.id, "")).toBe(false);
      expect(store.renameWorkspace(w.id, "a")).toBe(false); // same value, no-op
      expect(store.renameWorkspace(w.id, "b")).toBe(true);
      expect(store.getWorkspaces()[0].name).toBe("b");
      store.dispose();
    });

    it("deleteWorkspace removes record and leaves pinnedDirectories alone", () => {
      const store = createPreferencesStore(filePath);
      store.pinDirectory(A_PATH);
      const w = store.createWorkspace("w")!;
      store.addFolderToWorkspace(w.id, A_PATH);
      expect(store.deleteWorkspace("missing")).toBe(false);
      expect(store.deleteWorkspace(w.id)).toBe(true);
      expect(store.getWorkspaces()).toEqual([]);
      expect(store.getPinnedDirectories()).toEqual([A_PATH]);
      store.dispose();
    });

    it("setWorkspaceCollapsed toggles flag; no-op on same value or unknown id", () => {
      const store = createPreferencesStore(filePath);
      const w = store.createWorkspace("w")!;
      expect(store.setWorkspaceCollapsed("missing", true)).toBe(false);
      expect(store.setWorkspaceCollapsed(w.id, false)).toBe(false); // already false
      expect(store.setWorkspaceCollapsed(w.id, true)).toBe(true);
      expect(store.getWorkspaces()[0].collapsed).toBe(true);
      store.dispose();
    });

    it("addFolderToWorkspace appends and is idempotent on duplicate", () => {
      const store = createPreferencesStore(filePath);
      const w = store.createWorkspace("w")!;
      expect(store.addFolderToWorkspace(w.id, A_PATH)).toBe(true);
      expect(store.addFolderToWorkspace(w.id, A_PATH)).toBe(false); // idempotent
      expect(store.getWorkspaces()[0].folders).toEqual([A_PATH]);
      store.dispose();
    });

    it("single-membership: adding folder to workspace B detaches it from workspace A", () => {
      const store = createPreferencesStore(filePath);
      const a = store.createWorkspace("a")!;
      const b = store.createWorkspace("b")!;
      store.addFolderToWorkspace(a.id, A_PATH);
      store.addFolderToWorkspace(b.id, A_PATH);
      const ws = store.getWorkspaces();
      expect(ws.find((w) => w.id === a.id)!.folders).toEqual([]);
      expect(ws.find((w) => w.id === b.id)!.folders).toEqual([A_PATH]);
      store.dispose();
    });

    it("adding folder does NOT touch pinnedDirectories", () => {
      const store = createPreferencesStore(filePath);
      store.pinDirectory(A_PATH);
      const w = store.createWorkspace("w")!;
      store.addFolderToWorkspace(w.id, A_PATH);
      expect(store.getPinnedDirectories()).toEqual([A_PATH]);
      expect(store.getWorkspaces()[0].folders).toEqual([A_PATH]);
      store.dispose();
    });

    it("removeFolderFromWorkspace does NOT touch pinnedDirectories", () => {
      const store = createPreferencesStore(filePath);
      store.pinDirectory(A_PATH);
      const w = store.createWorkspace("w")!;
      store.addFolderToWorkspace(w.id, A_PATH);
      expect(store.removeFolderFromWorkspace(w.id, A_PATH)).toBe(true);
      expect(store.removeFolderFromWorkspace(w.id, A_PATH)).toBe(false); // not member
      expect(store.getPinnedDirectories()).toEqual([A_PATH]);
      expect(store.getWorkspaces()[0].folders).toEqual([]);
      store.dispose();
    });

    it("reorderWorkspaceFolders rejects mismatched set", () => {
      const store = createPreferencesStore(filePath);
      const w = store.createWorkspace("w")!;
      store.addFolderToWorkspace(w.id, A_PATH);
      store.addFolderToWorkspace(w.id, B_PATH);
      expect(store.reorderWorkspaceFolders(w.id, [A_PATH])).toBe(false); // missing B
      expect(store.reorderWorkspaceFolders(w.id, [A_PATH, B_PATH, X_PATH])).toBe(false); // extra
      expect(store.reorderWorkspaceFolders(w.id, [B_PATH, A_PATH])).toBe(true);
      expect(store.getWorkspaces()[0].folders).toEqual([B_PATH, A_PATH]);
      store.dispose();
    });

    it("reorderWorkspaces rejects mismatched id set", () => {
      const store = createPreferencesStore(filePath);
      const a = store.createWorkspace("a")!;
      const b = store.createWorkspace("b")!;
      expect(store.reorderWorkspaces([a.id])).toBe(false);
      expect(store.reorderWorkspaces([a.id, b.id, "ghost"])).toBe(false);
      expect(store.reorderWorkspaces([b.id, a.id])).toBe(true);
      expect(store.getWorkspaces().map((w) => w.id)).toEqual([b.id, a.id]);
      store.dispose();
    });

    it("workspaces persist round-trip through file with debounced write", () => {
      const store = createPreferencesStore(filePath);
      const w = store.createWorkspace("persisted")!;
      store.addFolderToWorkspace(w.id, A_PATH);
      store.setWorkspaceCollapsed(w.id, true);
      store.flush();
      const data = JSON.parse(fs.readFileSync(filePath, "utf-8"));
      expect(data.workspaces).toHaveLength(1);
      expect(data.workspaces[0]).toMatchObject({
        id: w.id, name: "persisted", collapsed: true, folders: [A_PATH],
      });
      store.dispose();
    });

    it("mutation triggers debounced save", () => {
      const store = createPreferencesStore(filePath);
      store.createWorkspace("x");
      expect(fs.existsSync(filePath)).toBe(false);
      vi.advanceTimersByTime(1000);
      const data = JSON.parse(fs.readFileSync(filePath, "utf-8"));
      expect(data.workspaces).toHaveLength(1);
      store.dispose();
    });

    it("getWorkspaces returns defensive clones — callers cannot mutate internal state", () => {
      const store = createPreferencesStore(filePath);
      const w = store.createWorkspace("w")!;
      store.addFolderToWorkspace(w.id, A_PATH);
      const snap = store.getWorkspaces();
      snap[0].folders.push("/poisoned");
      snap[0].name = "poisoned";
      const fresh = store.getWorkspaces();
      expect(fresh[0].folders).toEqual([A_PATH]);
      expect(fresh[0].name).toBe("w");
      store.dispose();
    });
  });

  describe("displayPrefs (configurable-chat-display)", () => {
    it("returns undefined when never seeded", () => {
      const store = createPreferencesStore(filePath);
      expect(store.getDisplayPrefs()).toBeUndefined();
      store.dispose();
    });

    it("setDisplayPrefs seeds and persists round-trip", () => {
      const store = createPreferencesStore(filePath);
      const merged = store.setDisplayPrefs({ debugTools: true, toolCalls: { bash: true } });
      expect(merged.debugTools).toBe(true);
      expect(merged.toolCalls.bash).toBe(true);
      store.flush();
      const data = JSON.parse(fs.readFileSync(filePath, "utf-8"));
      expect(data.displayPrefs.debugTools).toBe(true);
      expect(data.displayPrefs.toolCalls.bash).toBe(true);
      store.dispose();
    });

    it("PATCH-style merge preserves existing fields and deep-merges toolCalls", () => {
      const store = createPreferencesStore(filePath);
      store.setDisplayPrefs({
        tokenStatsBar: true,
        contextUsageBar: true,
        reasoning: false,
        toolResults: true,
        turnMetadata: true,
        debugTools: false,
        toolCalls: { read: true, bash: true, edit: true, agent: true, generic: true },
      });
      const merged = store.setDisplayPrefs({ debugTools: true, toolCalls: { bash: false } });
      expect(merged.debugTools).toBe(true);
      expect(merged.tokenStatsBar).toBe(true); // preserved
      expect(merged.toolCalls.bash).toBe(false); // merged
      expect(merged.toolCalls.read).toBe(true); // preserved
      store.dispose();
    });

    it("reloads displayPrefs from disk on construction", () => {
      const store1 = createPreferencesStore(filePath);
      store1.setDisplayPrefs({ debugTools: true });
      store1.flush();
      store1.dispose();
      const store2 = createPreferencesStore(filePath);
      expect(store2.getDisplayPrefs()?.debugTools).toBe(true);
      store2.dispose();
    });

    // See change: reasoning-auto-collapse-timer.
    it("PATCH omitting reasoningAutoCollapseMs preserves the stored value", () => {
      const store = createPreferencesStore(filePath);
      store.setDisplayPrefs({ reasoningAutoCollapseMs: 5000 });
      // An unrelated PATCH (toggle reasoning) must not reset the numeric field.
      const merged = store.setDisplayPrefs({ reasoning: true });
      expect(merged.reasoningAutoCollapseMs).toBe(5000);
      store.dispose();
    });

    it("backfills reasoningAutoCollapseMs to 30000 for a legacy displayPrefs file", () => {
      fs.writeFileSync(filePath, JSON.stringify({
        displayPrefs: {
          tokenStatsBar: true,
          contextUsageBar: true,
          reasoning: false,
          toolResults: true,
          turnMetadata: true,
          debugTools: false,
          toolCalls: { read: true, bash: true, edit: true, agent: true, generic: true },
        },
      }));
      const store = createPreferencesStore(filePath);
      expect(store.getDisplayPrefs()?.reasoningAutoCollapseMs).toBe(30000);
      store.dispose();
    });

    it("backfills changeSummaryTable to true for a legacy displayPrefs file", () => {
      fs.writeFileSync(filePath, JSON.stringify({
        displayPrefs: {
          tokenStatsBar: true,
          contextUsageBar: true,
          reasoning: false,
          toolResults: true,
          turnMetadata: true,
          debugTools: false,
          toolCalls: { read: true, bash: true, edit: true, agent: true, generic: true },
        },
      }));
      const store = createPreferencesStore(filePath);
      expect(store.getDisplayPrefs()?.changeSummaryTable).toBe(true);
      store.dispose();
    });

    it("PATCH omitting changeSummaryTable preserves the stored value", () => {
      const store = createPreferencesStore(filePath);
      store.setDisplayPrefs({ changeSummaryTable: false });
      const merged = store.setDisplayPrefs({ reasoning: true });
      expect(merged.changeSummaryTable).toBe(false);
      store.dispose();
    });

    it("backfills reserveProcessLineAtIdle to false for a legacy displayPrefs file", () => {
      fs.writeFileSync(filePath, JSON.stringify({
        displayPrefs: {
          tokenStatsBar: true,
          contextUsageBar: true,
          reasoning: false,
          toolResults: true,
          turnMetadata: true,
          debugTools: false,
          toolCalls: { read: true, bash: true, edit: true, agent: true, generic: true },
        },
      }));
      const store = createPreferencesStore(filePath);
      expect(store.getDisplayPrefs()?.reserveProcessLineAtIdle).toBe(false);
      store.dispose();
    });

    it("PATCH omitting reserveProcessLineAtIdle preserves the stored value", () => {
      const store = createPreferencesStore(filePath);
      store.setDisplayPrefs({ reserveProcessLineAtIdle: true });
      const merged = store.setDisplayPrefs({ reasoning: true });
      expect(merged.reserveProcessLineAtIdle).toBe(true);
      store.dispose();
    });

    // opt-in-out-of-cwd-session-diffs (E8): default OFF for legacy files.
    it("backfills showOutOfCwdSessionDiffs to false for a legacy displayPrefs file", () => {
      fs.writeFileSync(filePath, JSON.stringify({
        displayPrefs: {
          tokenStatsBar: true,
          contextUsageBar: true,
          reasoning: false,
          toolResults: true,
          turnMetadata: true,
          debugTools: false,
          toolCalls: { read: true, bash: true, edit: true, agent: true, generic: true },
        },
      }));
      const store = createPreferencesStore(filePath);
      expect(store.getDisplayPrefs()?.showOutOfCwdSessionDiffs).toBe(false);
      store.dispose();
    });

    // ── gate-notify-rows-by-level ────────────────────────────────────────
    const LEGACY_DISPLAY_PREFS = {
      tokenStatsBar: true,
      contextUsageBar: true,
      reasoning: false,
      toolResults: true,
      turnMetadata: true,
      debugTools: false,
      toolCalls: { read: true, bash: true, edit: true, agent: true, generic: true },
    };

    // 2.11 / test-plan #E7
    it("backfills notifyMinLevel to 'all' for a legacy displayPrefs file", () => {
      fs.writeFileSync(filePath, JSON.stringify({ displayPrefs: LEGACY_DISPLAY_PREFS }));
      const store = createPreferencesStore(filePath);
      expect(store.getDisplayPrefs()?.notifyMinLevel).toBe("all");
      store.dispose();
    });

    // 2.12 / test-plan #E8 — a PATCH of an unrelated field must not drop it.
    it("preserves a stored notifyMinLevel across a partial PATCH", () => {
      fs.writeFileSync(filePath, JSON.stringify({
        displayPrefs: { ...LEGACY_DISPLAY_PREFS, notifyMinLevel: "warnings" },
      }));
      const store = createPreferencesStore(filePath);
      const returned = store.setDisplayPrefs({ reasoning: true });
      // Returned (broadcast) value AND the stored value both survive.
      expect(returned.notifyMinLevel).toBe("warnings");
      expect(store.getDisplayPrefs()?.notifyMinLevel).toBe("warnings");
      expect(returned.reasoning).toBe(true);
      store.dispose();
    });

    // 2.12 / test-plan #E8 — the seedless `base` literal path.
    it("carries notifyMinLevel through setDisplayPrefs with no prior prefs", () => {
      const store = createPreferencesStore(filePath);
      const returned = store.setDisplayPrefs({ notifyMinLevel: "errors" });
      expect(returned.notifyMinLevel).toBe("errors");
      expect(store.getDisplayPrefs()?.notifyMinLevel).toBe("errors");
      // …and a later unrelated PATCH still preserves it.
      expect(store.setDisplayPrefs({ debugTools: true }).notifyMinLevel).toBe("errors");
      store.dispose();
    });

    // 2.13 / test-plan #X1 — a hand-edited garbage floor must not suppress.
    it("does not let a corrupt persisted notifyMinLevel suppress an error notify", () => {
      fs.writeFileSync(filePath, JSON.stringify({
        displayPrefs: { ...LEGACY_DISPLAY_PREFS, notifyMinLevel: "oops" },
      }));
      const store = createPreferencesStore(filePath);
      const stored = store.getDisplayPrefs()?.notifyMinLevel;
      // The store round-trips whatever is on disk; the predicate is what must
      // fail open. Assert the end-to-end guarantee, not the storage shape.
      for (const level of ["info", "success", "warning", "error"]) {
        expect(
          isNotifyRowVisible({ content: "notify", method: "notify", level }, stored),
          `level=${level}`,
        ).toBe(true);
      }
      store.dispose();
    });

    // 2.15 / test-plan #X3 — absent parent key, and absent file entirely.
    // Names what it actually asserts: an ABSENT floor (no displayPrefs key, or
    // no file at all) still fails open at the predicate. It does not claim the
    // store never yields `undefined` — that guarantee is not tested here.
    it("fails open when the store yields no notifyMinLevel at all", () => {
      fs.writeFileSync(filePath, JSON.stringify({ someOtherKey: 1 }));
      const store1 = createPreferencesStore(filePath);
      // No displayPrefs at all → nothing to backfill; the predicate still must
      // not suppress anything when handed the resulting undefined floor.
      const floor1 = store1.getDisplayPrefs()?.notifyMinLevel;
      expect(isNotifyRowVisible({ content: "notify", method: "notify", level: "error" }, floor1))
        .toBe(true);
      expect(isNotifyRowVisible({ content: "notify", method: "notify", level: "info" }, floor1))
        .toBe(true);
      store1.dispose();

      fs.rmSync(filePath, { force: true });
      const store2 = createPreferencesStore(filePath);
      const floor2 = store2.getDisplayPrefs()?.notifyMinLevel;
      expect(isNotifyRowVisible({ content: "notify", method: "notify", level: "info" }, floor2))
        .toBe(true);
      store2.dispose();
    });

    // ── render-inline-reasoning-and-custom-entries (E4) ──────────────────
    // Legacy persisted displayPrefs predating the two new fields must load
    // with the fields RESOLVED to defaults, never undefined: the backfill is
    // what injects defaults into already-persisted legacy files (not
    // mergeDisplayPrefs, which only sees live requests).
    const NEW_FIELDS_LEGACY_DISPLAY_PREFS = {
      tokenStatsBar: true,
      contextUsageBar: true,
      reasoning: false,
      toolResults: true,
      turnMetadata: true,
      debugTools: false,
      toolCalls: { read: true, bash: true, edit: true, agent: true, generic: true },
      reasoningAutoCollapseMs: 30000,
      keepReasoningOpenUntilTurnEnds: false,
      toolGroupDefaultCollapsed: false,
      changeSummaryTable: true,
      reserveProcessLineAtIdle: false,
      showOutOfCwdSessionDiffs: false,
      notifyMinLevel: "all",
    };

    it("backfills a legacy displayPrefs file: each configured group resolves to its default, never undefined (task 5.3)", () => {
      fs.writeFileSync(filePath, JSON.stringify({
        displayPrefs: NEW_FIELDS_LEGACY_DISPLAY_PREFS,
      }));
      const store = createPreferencesStore(filePath, {
        customEventGroupDefaults: { memory: false, search: true, other: true },
      });
      const prefs = store.getDisplayPrefs();
      expect(prefs?.customEventGroups).toEqual({ memory: false, search: true, other: true });
      expect(prefs?.reasoningInlineFlow).toBe(false);
      store.dispose();
    });

    // change: externalize-flows-and-subagents (D4): defaults are read through a getter, so plugin
    // groups merged after the store was built still seed gates (loaded and fresh prefs).
    it("reads customEventGroupDefaults through a getter: groups merged later seed gates", () => {
      fs.writeFileSync(filePath, JSON.stringify({ displayPrefs: NEW_FIELDS_LEGACY_DISPLAY_PREFS }));
      let defaults: Record<string, boolean> = { memory: false, other: true };
      const store = createPreferencesStore(filePath, { customEventGroupDefaults: () => defaults });
      expect((store.getDisplayPrefs() as any).customEventGroups).toEqual({ memory: false, other: true });
      defaults = { memory: false, subagents: true, diagnostics: false, other: true };
      expect((store.getDisplayPrefs() as any).customEventGroups).toEqual(defaults);
      // an explicit user choice is never overwritten by a later default
      store.setDisplayPrefs({ customEventGroups: { diagnostics: true } });
      expect((store.getDisplayPrefs() as any).customEventGroups.diagnostics).toBe(true);
      store.dispose();
      const fresh = createPreferencesStore(filePath.replace(".json", "-fresh.json"), { customEventGroupDefaults: () => defaults });
      expect((fresh.setDisplayPrefs({}) as any).customEventGroups).toEqual(defaults);
      fresh.dispose();
    });

    // change: keep-last-tool-call-open
    it("backfills the tool-call open-state fields to false and keeps a stored folded choice (E2)", () => {
      fs.writeFileSync(filePath, JSON.stringify({
        displayPrefs: { ...NEW_FIELDS_LEGACY_DISPLAY_PREFS, toolGroupDefaultCollapsed: true },
      }));
      const store = createPreferencesStore(filePath);
      const prefs = store.getDisplayPrefs();
      expect(prefs?.keepLastToolGroupOpen).toBe(false);
      expect(prefs?.openLastToolCall).toBe(false);
      expect(prefs?.toolGroupDefaultCollapsed).toBe(true);
      store.dispose();
    });

    it("a PATCH of another field keeps the tool-call open-state fields, also after reload (E3)", () => {
      fs.writeFileSync(filePath, JSON.stringify({
        displayPrefs: { ...NEW_FIELDS_LEGACY_DISPLAY_PREFS, keepLastToolGroupOpen: true, openLastToolCall: true },
      }));
      const store = createPreferencesStore(filePath);
      const returned = store.setDisplayPrefs({ reasoning: true });
      expect(returned).toMatchObject({ reasoning: true, keepLastToolGroupOpen: true, openLastToolCall: true });
      store.flush();
      store.dispose();
      const reloaded = createPreferencesStore(filePath);
      expect(reloaded.getDisplayPrefs()).toMatchObject({ reasoning: true, keepLastToolGroupOpen: true, openLastToolCall: true });
      reloaded.dispose();
    });

    it("migrates a legacy customEntryFallback=false onto customEventGroups.other at load (task 6.1)", () => {
      fs.writeFileSync(filePath, JSON.stringify({
        displayPrefs: { ...NEW_FIELDS_LEGACY_DISPLAY_PREFS, customEntryFallback: false },
      }));
      const store = createPreferencesStore(filePath, {
        customEventGroupDefaults: { memory: false, other: true },
      });
      const prefs = store.getDisplayPrefs() as any;
      // persisted false lands as other:false, not overwritten by the default
      expect(prefs.customEventGroups.other).toBe(false);
      // ...and as hidden for EVERY shipped group the old switch gated —
      // a hide-everything user keeps everything hidden (doubt-review fix)
      for (const g of ["memory", "search", "goals"]) { // core groups; plugin groups seed via configured defaults
        expect(prefs.customEventGroups[g]).toBe(false);
      }
      // ...and for USER-CONFIGURED groups (CodeRabbit Xw): a configured id
      // absent from the prefs also seeds hidden, not its visible default.
      const storeXw = createPreferencesStore(filePath, {
        customEventGroupDefaults: { memory: false, other: true, myplugin: true },
      });
      const legacyFile = filePath.replace(".json", "-xw.json");
      fs.writeFileSync(legacyFile, JSON.stringify({
        displayPrefs: { ...NEW_FIELDS_LEGACY_DISPLAY_PREFS, customEntryFallback: false },
      }));
      const storeXw2 = createPreferencesStore(legacyFile, {
        customEventGroupDefaults: { memory: false, other: true, myplugin: true },
      });
      expect((storeXw2.getDisplayPrefs() as any).customEventGroups.myplugin).toBe(false);
      storeXw.dispose();
      storeXw2.dispose();
      expect(prefs.customEntryFallback).toBeUndefined();
      // the migration is DURABLE on the load that performs it: flush and
      // assert the on-disk file no longer carries the legacy field
      store.flush();
      const onDisk = JSON.parse(fs.readFileSync(filePath, "utf-8"));
      expect(onDisk.displayPrefs.customEntryFallback).toBeUndefined();
      // second load performs no further migration and keeps the user choice
      const store2 = createPreferencesStore(filePath, {
        customEventGroupDefaults: { memory: false, other: true },
      });
      const again = store2.getDisplayPrefs() as any;
      expect(again.customEventGroups.other).toBe(false);
      store.dispose();
      store2.dispose();
    });

    it("setDisplayPrefs base/merged literals carry the new defaults (E4)", () => {
      const store = createPreferencesStore(filePath, {
        customEventGroupDefaults: { memory: false, search: true, other: true },
      });
      const merged = store.setDisplayPrefs({ debugTools: true });
      expect(merged.customEventGroups).toEqual({ memory: false, search: true, other: true });
      expect(merged.reasoningInlineFlow).toBe(false);
      // An unrelated PATCH must not reset a stored value of either field.
      store.setDisplayPrefs({ reasoningInlineFlow: true, customEventGroups: { memory: true } });
      const again = store.setDisplayPrefs({ debugTools: false });
      expect(again.reasoningInlineFlow).toBe(true);
      // PATCH of one group id preserves every other key (task 5.4 arm)
      expect(again.customEventGroups.memory).toBe(true);
      expect(again.customEventGroups.search).toBe(true);
      expect(again.customEventGroups.other).toBe(true);
      store.dispose();
    });
  });

  describe("openspec update signatures", () => {
    it("returns undefined for unknown cwd", () => {
      const store = createPreferencesStore(filePath);
      expect(store.getOpenSpecUpdateSignature(A_PATH)).toBeUndefined();
      store.dispose();
    });

    it("sets and gets a per-cwd signature, persisting across reloads", () => {
      const store1 = createPreferencesStore(filePath);
      store1.setOpenSpecUpdateSignature(A_PATH, "sig-abc");
      store1.flush();
      store1.dispose();
      const store2 = createPreferencesStore(filePath);
      expect(store2.getOpenSpecUpdateSignature(A_PATH)).toBe("sig-abc");
      expect(store2.getOpenSpecUpdateSignature(B_PATH)).toBeUndefined();
      store2.dispose();
    });

    it("overwrites an existing signature", () => {
      const store = createPreferencesStore(filePath);
      store.setOpenSpecUpdateSignature(A_PATH, "sig-1");
      store.setOpenSpecUpdateSignature(A_PATH, "sig-2");
      expect(store.getOpenSpecUpdateSignature(A_PATH)).toBe("sig-2");
      store.dispose();
    });
  });

  // See change: enrich-model-selector-capabilities-favorites.
  describe("favorite models", () => {
    it("add/remove/dedupe and persist across reload", () => {
      const store = createPreferencesStore(filePath);
      store.addFavoriteModel("anthropic/claude-opus-4-7");
      store.addFavoriteModel("anthropic/claude-opus-4-7"); // dedupe no-op
      store.addFavoriteModel("proxy/cc/claude-opus-4-7");
      expect(store.getFavoriteModels()).toEqual([
        "anthropic/claude-opus-4-7",
        "proxy/cc/claude-opus-4-7",
      ]);
      store.removeFavoriteModel("anthropic/claude-opus-4-7");
      store.removeFavoriteModel("not-present"); // no-op
      expect(store.getFavoriteModels()).toEqual(["proxy/cc/claude-opus-4-7"]);
      vi.advanceTimersByTime(1100);
      store.dispose();

      const reloaded = createPreferencesStore(filePath);
      expect(reloaded.getFavoriteModels()).toEqual(["proxy/cc/claude-opus-4-7"]);
      reloaded.dispose();
    });

    it("defaults to [] for a legacy file with no favoriteModels key", () => {
      fs.writeFileSync(filePath, JSON.stringify({ pinnedDirectories: [], sessionOrder: {} }));
      const store = createPreferencesStore(filePath);
      expect(store.getFavoriteModels()).toEqual([]);
      store.dispose();
    });
  });

  // ── persist-folder-collapse-server-side ──────────────────────────────
  describe("collapsedFolders", () => {
    it("E1: a legacy file without the field loads as []", () => {
      fs.writeFileSync(filePath, JSON.stringify({ pinnedDirectories: [], sessionOrder: {} }));
      const store = createPreferencesStore(filePath);
      expect(store.getCollapsedFolders()).toEqual([]);
      store.dispose();
    });

    it("E2: collapse from empty returns true and stores exactly the canonical key", () => {
      const store = createPreferencesStore(filePath);
      expect(store.setFolderCollapsed(A_PATH, true)).toBe(true);
      expect(store.getCollapsedFolders()).toEqual([A_PATH]);
      store.dispose();
    });

    it("E3: collapsing an already-collapsed folder is a no-op (false → no broadcast)", () => {
      const store = createPreferencesStore(filePath);
      store.setFolderCollapsed(A_PATH, true);
      expect(store.setFolderCollapsed(A_PATH, true)).toBe(false);
      expect(store.getCollapsedFolders()).toEqual([A_PATH]);
      store.dispose();
    });

    it("E4: expanding a collapsed folder returns true and empties the array", () => {
      const store = createPreferencesStore(filePath);
      store.setFolderCollapsed(A_PATH, true);
      expect(store.setFolderCollapsed(A_PATH, false)).toBe(true);
      expect(store.getCollapsedFolders()).toEqual([]);
      store.dispose();
    });

    it("E5: expanding a folder that is not collapsed is a no-op", () => {
      const store = createPreferencesStore(filePath);
      expect(store.setFolderCollapsed(A_PATH, false)).toBe(false);
      expect(store.getCollapsedFolders()).toEqual([]);
      store.dispose();
    });

    it("E10: stores the path as given, NOT symlink-resolved", () => {
      const store = createPreferencesStore(filePath);
      vi.mocked(safeRealpathSync).mockClear();
      store.setFolderCollapsed(A_PATH, true);
      expect(store.getCollapsedFolders()).toEqual([A_PATH]);
      // Unlike `pinnedDirectories`, a collapsed path must never be realpath'd —
      // the browser cannot resolve symlinks. See design D3 invariant.
      expect(vi.mocked(safeRealpathSync)).not.toHaveBeenCalled();
      store.dispose();
    });

    it("E11: 1,000 persisted entries all load without truncation", () => {
      const many = Array.from({ length: 1000 }, (_, i) => path.join(tmpDir, `f-${i}`));
      fs.writeFileSync(
        filePath,
        JSON.stringify({ pinnedDirectories: [], sessionOrder: {}, collapsedFolders: many }),
      );
      const store = createPreferencesStore(filePath);
      const got = store.getCollapsedFolders();
      expect(got).toHaveLength(1000);
      expect(got).toContain(many[0]);
      expect(got).toContain(many[999]);
      store.dispose();
    });

    it("E12: survives the debounced-write restart round-trip", () => {
      const store = createPreferencesStore(filePath);
      store.setFolderCollapsed(A_PATH, true);
      store.flush();
      store.dispose();
      const reloaded = createPreferencesStore(filePath);
      expect(reloaded.getCollapsedFolders()).toEqual([A_PATH]);
      reloaded.dispose();
    });

    it("E13: a group key no session reports survives session-list churn (no prune)", () => {
      const store = createPreferencesStore(filePath);
      store.setFolderCollapsed(A_PATH, true);
      // Spawn/archive churn touches the order map only; the store exposes no
      // prune API and must retain the entry.
      store.setSessionOrder({ [B_PATH]: ["s1"] });
      store.setSessionOrder({ [B_PATH]: ["s2"] });
      expect(store.getCollapsedFolders()).toEqual([A_PATH]);
      store.dispose();
    });

    it("X8: a corrupt (non-array) field falls back to [] without failing the load", () => {
      fs.writeFileSync(
        filePath,
        JSON.stringify({ pinnedDirectories: [A_PATH], collapsedFolders: "/repo/a" }),
      );
      const store = createPreferencesStore(filePath);
      expect(store.getCollapsedFolders()).toEqual([]);
      // The rest of the file still loads.
      expect(store.getPinnedDirectories()).toEqual([A_PATH]);
      store.dispose();
    });

    it("canonicalizes separator drift on load (dedupes spellings)", () => {
      fs.writeFileSync(
        filePath,
        JSON.stringify({
          pinnedDirectories: [],
          sessionOrder: {},
          collapsedFolders: [`${A_PATH}/`, A_PATH],
        }),
      );
      const store = createPreferencesStore(filePath);
      expect(store.getCollapsedFolders()).toEqual([A_PATH]);
      store.dispose();
    });

    it("collapses/expands idempotently across path spellings", () => {
      const store = createPreferencesStore(filePath);
      store.setFolderCollapsed(A_PATH, true);
      // Same directory, trailing-separator spelling: recognised, one entry.
      expect(store.setFolderCollapsed(`${A_PATH}/`, false)).toBe(true);
      expect(store.getCollapsedFolders()).toEqual([]);
      store.dispose();
    });
  });
  // See change: session-list-group-by.
  describe("group-by prefs", () => {
    it("absent fields load as defaults (none / {} / [])", () => {
      fs.writeFileSync(filePath, JSON.stringify({ pinnedDirectories: [], sessionOrder: {} }));
      const store = createPreferencesStore(filePath);
      expect(store.getGroupByPrefs()).toEqual({ defaultGroupBy: "none", folderGroupBy: {}, collapsedLanes: [] });
      store.dispose();
    });

    it("sets and clears a folder mode under the canonical key", () => {
      const store = createPreferencesStore(filePath);
      expect(store.setFolderGroupBy(`${A_PATH}/`, "status")).toBe(true);
      expect(store.getGroupByPrefs().folderGroupBy).toEqual({ [A_PATH]: "status" });
      // same spelling → no-op
      expect(store.setFolderGroupBy(A_PATH, "status")).toBe(false);
      expect(store.setFolderGroupBy(A_PATH, "location")).toBe(true);
      expect(store.setFolderGroupBy(A_PATH, null)).toBe(true);
      expect(store.getGroupByPrefs().folderGroupBy).toEqual({});
      expect(store.setFolderGroupBy(A_PATH, null)).toBe(false);
      store.dispose();
    });

    it("rejects an invalid folder mode with no mutation", () => {
      const store = createPreferencesStore(filePath);
      expect(store.setFolderGroupBy(A_PATH, "bogus" as never)).toBe(false);
      expect(store.getGroupByPrefs().folderGroupBy).toEqual({});
      store.dispose();
    });

    it("sets the default; invalid or unchanged default is a no-op", () => {
      const store = createPreferencesStore(filePath);
      expect(store.setDefaultGroupBy("location")).toBe(true);
      expect(store.setDefaultGroupBy("location")).toBe(false);
      expect(store.setDefaultGroupBy("nope" as never)).toBe(false);
      expect(store.getGroupByPrefs().defaultGroupBy).toBe("location");
      store.dispose();
    });

    it("sets and clears lane collapse keyed <pathKey>::<lane>", () => {
      const store = createPreferencesStore(filePath);
      expect(store.setLaneCollapsed(`${A_PATH}/`, "idle", true)).toBe(true);
      expect(store.getGroupByPrefs().collapsedLanes).toEqual([`${A_PATH}::idle`]);
      expect(store.setLaneCollapsed(A_PATH, "idle", true)).toBe(false);
      expect(store.setLaneCollapsed(A_PATH, "bogus" as never, true)).toBe(false);
      expect(store.setLaneCollapsed(A_PATH, "idle", false)).toBe(true);
      expect(store.getGroupByPrefs().collapsedLanes).toEqual([]);
      expect(store.setLaneCollapsed(A_PATH, "idle", false)).toBe(false);
      store.dispose();
    });

    it("survives the debounced-write restart round-trip and is never pruned", () => {
      const store = createPreferencesStore(filePath);
      store.setFolderGroupBy(A_PATH, "status");
      store.setDefaultGroupBy("location");
      store.setLaneCollapsed(A_PATH, "working", true);
      store.setSessionOrder({ [B_PATH]: ["s1"] });
      store.setSessionOrder({ [B_PATH]: ["s2"] });
      store.flush();
      store.dispose();
      const reloaded = createPreferencesStore(filePath);
      expect(reloaded.getGroupByPrefs()).toEqual({
        defaultGroupBy: "location",
        folderGroupBy: { [A_PATH]: "status" },
        collapsedLanes: [`${A_PATH}::working`],
      });
      reloaded.dispose();
    });

    it("drops invalid values on load and canonicalizes keys", () => {
      fs.writeFileSync(
        filePath,
        JSON.stringify({
          pinnedDirectories: [A_PATH],
          sessionOrder: {},
          defaultGroupBy: "weird",
          folderGroupBy: { [`${A_PATH}/`]: "status", [B_PATH]: "nope", [X_PATH]: 3 },
          collapsedLanes: [`${A_PATH}/::idle`, `${A_PATH}::idle`, `${B_PATH}::bogus`, 7],
        }),
      );
      const store = createPreferencesStore(filePath);
      expect(store.getGroupByPrefs()).toEqual({
        defaultGroupBy: "none",
        folderGroupBy: { [A_PATH]: "status" },
        collapsedLanes: [`${A_PATH}::idle`],
      });
      expect(store.getPinnedDirectories()).toEqual([A_PATH]);
      store.dispose();
    });

    it("corrupt container types fall back to defaults without failing the load", () => {
      fs.writeFileSync(
        filePath,
        JSON.stringify({ pinnedDirectories: [A_PATH], folderGroupBy: ["x"], collapsedLanes: "y" }),
      );
      const store = createPreferencesStore(filePath);
      expect(store.getGroupByPrefs()).toEqual({ defaultGroupBy: "none", folderGroupBy: {}, collapsedLanes: [] });
      expect(store.getPinnedDirectories()).toEqual([A_PATH]);
      store.dispose();
    });
  });
});

// ── move-canvas-server-chip-to-dock-lane (E15) ────────────────────────────────
describe("dockSurfaceAutoHide persistence", () => {
  let tmpDir: string;
  let filePath: string;
  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "pref-dock-surface-"));
    filePath = path.join(tmpDir, "preferences.json");
  });
  afterEach(() => fs.rmSync(tmpDir, { recursive: true, force: true }));

  it("E15: an old prefs file without the field is backfilled to true", () => {
    fs.writeFileSync(
      filePath,
      JSON.stringify({ displayPrefs: { tokenStatsBar: true, contextUsageBar: true, reasoning: false, toolResults: true, turnMetadata: true, debugTools: false, toolCalls: { read: true, bash: true, edit: true, generic: true } } }),
    );
    const store = createPreferencesStore(filePath);
    expect(store.getDisplayPrefs()?.dockSurfaceAutoHide).toBe(true);
    store.dispose();
  });

  it("E15: seeding from nothing yields true; a user false survives a partial merge", () => {
    const store = createPreferencesStore(filePath);
    expect(store.setDisplayPrefs({ debugTools: true }).dockSurfaceAutoHide).toBe(true);
    expect(store.setDisplayPrefs({ dockSurfaceAutoHide: false }).dockSurfaceAutoHide).toBe(false);
    expect(store.setDisplayPrefs({ reasoning: true }).dockSurfaceAutoHide).toBe(false);
    store.dispose();
  });
});
