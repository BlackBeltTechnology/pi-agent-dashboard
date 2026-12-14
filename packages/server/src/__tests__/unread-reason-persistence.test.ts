import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { readSessionMeta, writeSessionMeta } from "@blackbelt-technology/pi-dashboard-shared/session-meta.js";
import { afterEach, describe, expect, it } from "vitest";
import { createMemorySessionManager } from "../session/memory-session-manager.js";
import { sessionFromMeta } from "../session/session-scanner.js";
import { sessionToMeta } from "../session/session-to-meta.js";

/**
 * `unreadReason` / `unreadAt` survive a restart (sessionToMeta → .meta.json →
 * scanner restore) and a bridge re-register.
 * See change: add-review-rows-to-question-stack (test-plan #E5, #E6).
 */
describe("unread reason/time persistence", () => {
  const dirs: string[] = [];
  afterEach(() => {
    for (const d of dirs.splice(0)) fs.rmSync(d, { recursive: true, force: true });
  });

  it("E5: round-trips unread, unreadReason and unreadAt through meta and scanner restore", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "unread-reason-"));
    dirs.push(dir);
    const sessionFile = path.join(dir, "2026-01-01T00-00-00-000Z_sess-a.jsonl");
    fs.writeFileSync(sessionFile, "");

    const manager = createMemorySessionManager();
    const session = manager.register({ id: "sess-a", cwd: "/tmp/p", source: "cli", startedAt: 1 } as any);
    manager.update("sess-a", { unread: true, unreadReason: "crash", unreadAt: 1765533600000 });
    writeSessionMeta(sessionFile, sessionToMeta(manager.get("sess-a") ?? session));

    const restored = sessionFromMeta("sess-a", sessionFile, dir, readSessionMeta(sessionFile) ?? {}, 1);
    expect(restored.unread).toBe(true);
    expect(restored.unreadReason).toBe("crash");
    expect(restored.unreadAt).toBe(1765533600000);
  });

  it("E6: a bridge re-register for the same id keeps unread, reason and time (memory + saved meta)", () => {
    const manager = createMemorySessionManager();
    const params = { id: "sess-b", cwd: "/tmp/p", source: "cli", startedAt: 1 } as any;
    manager.register(params);
    manager.update("sess-b", { unread: true, unreadReason: "input", unreadAt: 777 });

    manager.register(params);

    const live = manager.get("sess-b");
    expect(live).toMatchObject({ unread: true, unreadReason: "input", unreadAt: 777 });
    expect(sessionToMeta(live!)).toMatchObject({ unread: true, unreadReason: "input", unreadAt: 777 });
  });
});
