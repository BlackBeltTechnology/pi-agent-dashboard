// Forked from pi-blackhole v0.6.0 tests/blackhole-recall.test.ts (MIT, © 2026 k0valik).
/**
 * Tests for the /context recall command — search session history.
 */

import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const testRoot = join(tmpdir(), `pi-blackhole-recall-test-${process.pid}-${Date.now()}`);

vi.mock("@earendil-works/pi-coding-agent", () => ({
  getAgentDir: () => join(testRoot, "agent"),
}));

import { registerVccRecallCommand } from "../commands/vcc-recall.js";

function createMockEnvironment() {
  const sentMessages: Array<{ content: string; customType: string }> = [];
  const handlerMap = new Map<string, (args: string, ctx: unknown) => Promise<void>>();

  const pi: any = {
    registerCommand: vi.fn(
      (name: string, def: { handler: (args: string, ctx: unknown) => Promise<void> }) => {
        handlerMap.set(name, def.handler);
      },
    ),
    sendMessage: vi.fn(
      (
        msg: { content: string; customType: string; display: boolean },
        _opts: { triggerTurn: boolean },
      ) => {
        sentMessages.push(msg);
      },
    ),
  };

  /** Build a minimal session file with test messages */
  function createSessionFile(messages: Array<{ role: string; content: string }>): string {
    const dir = join(testRoot, "sessions");
    mkdirSync(dir, { recursive: true });
    const file = join(dir, `session-${Date.now()}.jsonl`);
    const lines = messages.map((m, i) =>
      JSON.stringify({
        type: "message",
        id: `m${i}`,
        timestamp: new Date().toISOString(),
        message: m,
      }),
    );
    writeFileSync(file, `${lines.join("\n")}\n`, "utf-8");
    return file;
  }

  return { pi, handlerMap, sentMessages, createSessionFile };
}

describe("/context recall command", () => {
  beforeEach(() => {
    mkdirSync(testRoot, { recursive: true });
  });

  afterEach(() => {
    rmSync(testRoot, { recursive: true, force: true });
  });

  it("registers the blackhole-recall command", () => {
    const { pi } = createMockEnvironment();
    registerVccRecallCommand(pi as any);
    expect(pi.registerCommand).toHaveBeenCalledWith("context recall", expect.any(Object));
    const callArgs = pi.registerCommand.mock.calls[0];
    expect(callArgs[0]).toBe("context recall");
    expect(callArgs[1].description.toLowerCase()).toContain("search");
  });

  it("shows recent entries when no query is provided", async () => {
    const { pi, handlerMap, sentMessages, createSessionFile } = createMockEnvironment();
    registerVccRecallCommand(pi as any);

    const sessionFile = createSessionFile([
      { role: "user", content: "Hello there" },
      { role: "assistant", content: "Hi, how can I help?" },
    ]);

    const ctx: any = {
      sessionManager: {
        getSessionFile: vi.fn(() => sessionFile),
        getBranch: vi.fn(() => [{ id: "m0" }, { id: "m1" }]),
        getSessionId: vi.fn(() => "test-session"),
      },
    };

    await handlerMap.get("context recall")!("", ctx);

    expect(sentMessages).toHaveLength(1);
    expect(sentMessages[0].customType).toBe("blackhole-recall");
    expect(sentMessages[0].content).toContain("#0");
    expect(sentMessages[0].content).toContain("#1");
  });

  it("searches and returns matches for a query", async () => {
    const { pi, handlerMap, sentMessages, createSessionFile } = createMockEnvironment();
    registerVccRecallCommand(pi as any);

    const sessionFile = createSessionFile([
      { role: "user", content: "Fix login bug" },
      { role: "assistant", content: "I will fix the authentication module" },
    ]);

    const ctx: any = {
      sessionManager: {
        getSessionFile: vi.fn(() => sessionFile),
        getBranch: vi.fn(() => [{ id: "m0" }, { id: "m1" }]),
        getSessionId: vi.fn(() => "test-session"),
      },
    };

    await handlerMap.get("context recall")!("login", ctx);

    expect(sentMessages).toHaveLength(1);
    expect(sentMessages[0].content).toContain("1 match in 2 entries");
    expect(sentMessages[0].content).toContain("login bug");
  });

  it("returns empty when no matches found", async () => {
    const { pi, handlerMap, sentMessages, createSessionFile } = createMockEnvironment();
    registerVccRecallCommand(pi as any);

    const sessionFile = createSessionFile([{ role: "user", content: "Hello" }]);

    const ctx: any = {
      sessionManager: {
        getSessionFile: vi.fn(() => sessionFile),
        getBranch: vi.fn(() => [{ id: "m0" }]),
        getSessionId: vi.fn(() => "test-session"),
      },
    };

    await handlerMap.get("context recall")!("nonexistent", ctx);

    expect(sentMessages).toHaveLength(1);
    expect(sentMessages[0].content).toContain('No matches for "nonexistent"');
  });

  it("shows error when no session file is available", async () => {
    const { pi, handlerMap } = createMockEnvironment();
    registerVccRecallCommand(pi as any);

    const notifyCalls: Array<{ msg: string; level: string }> = [];
    const ctx: any = {
      sessionManager: {
        getSessionFile: vi.fn(() => undefined),
      },
      ui: {
        notify: vi.fn((msg: string, level: string) => {
          notifyCalls.push({ msg, level });
        }),
      },
    };

    await handlerMap.get("context recall")!("test", ctx);

    expect(notifyCalls).toHaveLength(1);
    expect(notifyCalls[0].msg).toContain("No session file available");
    expect(notifyCalls[0].level).toBe("error");
  });

  it("does not include off-lineage results", async () => {
    const { pi, handlerMap, sentMessages, createSessionFile } = createMockEnvironment();
    registerVccRecallCommand(pi as any);

    const sessionFile = createSessionFile([
      { role: "user", content: "Public info" },
      { role: "assistant", content: "Secret info" },
    ]);

    const ctx: any = {
      sessionManager: {
        getSessionFile: vi.fn(() => sessionFile),
        getBranch: vi.fn(() => [{ id: "m0" }]), // only first entry in lineage
        getSessionId: vi.fn(() => "test-session"),
      },
    };

    await handlerMap.get("context recall")!("Secret", ctx);

    expect(sentMessages).toHaveLength(1);
    expect(sentMessages[0].content).toContain("No matches");
    expect(sentMessages[0].content).not.toContain("Secret info");
  });

  it("refuses content already in the current context window", async () => {
    const { pi, handlerMap, sentMessages, createSessionFile } = createMockEnvironment();
    registerVccRecallCommand(pi as any);

    const msgs = [
      { role: "user", content: "older content" },
      { role: "assistant", content: "live content" },
    ];
    const sessionFile = createSessionFile(msgs);

    const ctx: any = {
      sessionManager: {
        getSessionFile: vi.fn(() => sessionFile),
        getBranch: vi.fn(() => msgs.map((_, i) => ({ id: `m${i}` }))),
        getSessionId: vi.fn(() => "test-session"),
        buildSessionProjection: vi.fn(() => ({
          entries: [{ sourceEntry: { id: "m1" }, messages: [{ role: "assistant" }] }],
        })),
      },
    };

    await handlerMap.get("context recall")!("#1", ctx);

    expect(sentMessages).toHaveLength(1);
    expect(sentMessages[0].content).toContain("This context is already in the current window (#1)");
  });

  it("pagination via page:N works", async () => {
    const { pi, handlerMap, sentMessages, createSessionFile } = createMockEnvironment();
    registerVccRecallCommand(pi as any);

    // Create enough messages to test pagination
    const msgs: Array<{ role: string; content: string }> = [];
    for (let i = 0; i < 8; i++) {
      msgs.push({ role: "user", content: `test message ${i}` });
    }
    const sessionFile = createSessionFile(msgs);

    const ctx: any = {
      sessionManager: {
        getSessionFile: vi.fn(() => sessionFile),
        getBranch: vi.fn(() => msgs.map((_, i) => ({ id: `m${i}` }))),
        getSessionId: vi.fn(() => "test-session"),
      },
    };

    await handlerMap.get("context recall")!("test page:2", ctx);

    expect(sentMessages).toHaveLength(1);
    expect(sentMessages[0].content).toContain("Page 2/2");
  });

  it("guides instead of 'no matches' when the page is out of range", async () => {
    const { pi, handlerMap, sentMessages, createSessionFile } = createMockEnvironment();
    registerVccRecallCommand(pi as any);

    const msgs: Array<{ role: string; content: string }> = [];
    for (let i = 0; i < 8; i++) {
      msgs.push({ role: "user", content: `needle item ${i}` });
    }
    const sessionFile = createSessionFile(msgs);

    const ctx: any = {
      sessionManager: {
        getSessionFile: vi.fn(() => sessionFile),
        getBranch: vi.fn(() => msgs.map((_, i) => ({ id: `m${i}` }))),
        getSessionId: vi.fn(() => "test-session"),
      },
    };

    await handlerMap.get("context recall")!("needle page:5", ctx);

    expect(sentMessages).toHaveLength(1);
    expect(sentMessages[0].content).toContain("outside the available range 1-2");
    expect(sentMessages[0].content).toContain("Use a page between 1 and 2.");
    expect(sentMessages[0].content).not.toContain("No matches");
  });

  it("paginates past the old 50-hit search cap", async () => {
    const { pi, handlerMap, sentMessages, createSessionFile } = createMockEnvironment();
    registerVccRecallCommand(pi as any);

    const msgs: Array<{ role: string; content: string }> = [];
    for (let i = 0; i < 60; i++) {
      msgs.push({ role: "user", content: `needle item ${i}` });
    }
    const sessionFile = createSessionFile(msgs);

    const ctx: any = {
      sessionManager: {
        getSessionFile: vi.fn(() => sessionFile),
        getBranch: vi.fn(() => msgs.map((_, i) => ({ id: `m${i}` }))),
        getSessionId: vi.fn(() => "test-session"),
      },
    };

    await handlerMap.get("context recall")!("needle page:11", ctx);

    expect(sentMessages).toHaveLength(1);
    expect(sentMessages[0].content).toContain("Page 11/12");
    expect(sentMessages[0].content).toContain("#50 [user] needle item 50");
    expect(sentMessages[0].content).not.toContain("showing 50 of 60 matches");
  });

  it("paginates the no-query recent list", async () => {
    const { pi, handlerMap, sentMessages, createSessionFile } = createMockEnvironment();
    registerVccRecallCommand(pi as any);

    const msgs: Array<{ role: string; content: string }> = [];
    for (let i = 0; i < 30; i++) {
      msgs.push({ role: "user", content: `recent item ${i}` });
    }
    const sessionFile = createSessionFile(msgs);

    const ctx: any = {
      sessionManager: {
        getSessionFile: vi.fn(() => sessionFile),
        getBranch: vi.fn(() => msgs.map((_, i) => ({ id: `m${i}` }))),
        getSessionId: vi.fn(() => "test-session"),
      },
    };

    await handlerMap.get("context recall")!("page:2", ctx);

    expect(sentMessages).toHaveLength(1);
    expect(sentMessages[0].content).toContain("#0 [user] recent item 0");
    expect(sentMessages[0].content).toContain("#4 [user] recent item 4");
    expect(sentMessages[0].content).not.toContain("#5 [user] recent item 5");
  });
});
