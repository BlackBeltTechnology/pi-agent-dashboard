// Forked from pi-blackhole v0.5.20 tests/lazy-command-imports.test.ts (MIT, © 2026 k0valik).
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../hooks/before-compact.js", () => ({
  PI_VCC_COMPACT_INSTRUCTION: "__pi_vcc__",
  formatCompactionStats: vi.fn(),
}));
vi.mock("../om/pending.js", () => ({
  readPendingState: vi.fn(),
  clearPendingState: vi.fn(),
  hasPendingData: () => false,
}));

let imports: string[];
let cleanup: ReturnType<typeof vi.fn>;

beforeEach(() => {
  vi.resetModules();
  imports = [];
  cleanup = vi.fn(async () => {});
  vi.doMock("../commands/cleanup.js", () => {
    imports.push("cleanup");
    return { handleCleanup: cleanup };
  });
  vi.doMock("../project-recall/session-dir.js", () => {
    imports.push("session-dir");
    return { findGitRoot: vi.fn(async () => ({ root: "/project" })) };
  });
  vi.doMock("../project-recall/corpus.js", () => {
    imports.push("corpus");
    return {
      buildProjectMemoryCorpusAsync: vi.fn(async () => ({
        projectRoot: "/project",
        sessionsConsidered: 0,
        sessionsDiscovered: 0,
        sessionsSkippedByWindow: 0,
        entriesOutsideWindow: 0,
        entriesWithoutTimestamp: 0,
        observations: [],
        reflections: [],
        droppedIds: new Set(),
      })),
    };
  });
  vi.doMock("../project-recall/format-export.js", () => {
    imports.push("export-formatter");
    return { buildExportMarkdownAsync: vi.fn() };
  });
  vi.doMock("../project-recall/format-timeline-export.js", () => {
    imports.push("timeline-formatter");
    return { buildTimelineExportMarkdownAsync: vi.fn() };
  });
});

async function fixture() {
  const { registerPiVccCommand } = await import("../commands/pi-vcc.js");
  const { registerMemoryCommand } = await import("../commands/memory.js");
  const commands = new Map<string, any>();
  const ctx = {
    cwd: process.cwd(),
    sessionManager: { getSessionId: () => "test", getBranch: () => [] },
    compact: vi.fn(),
    ui: { notify: vi.fn() },
  };
  const pi = {
    registerCommand: (name: string, def: any) => {
      commands.set(name, def);
    },
  } as any;
  const runtime = { config: {}, ensureConfig: vi.fn() } as any;
  registerPiVccCommand(pi, runtime);
  registerMemoryCommand(pi, runtime);
  return { command: commands.get("context compact"), memory: commands.get("context memory"), ctx };
}

describe("lazy command imports", () => {
  it("does not load optional command modules for registration, completion or manual compaction", async () => {
    const { command, memory, ctx } = await fixture();
    expect(imports).toEqual([]);
    await command.handler("", ctx);
    await memory.handler("cleanup extra", { ...ctx, getBranch: () => [] });
    expect(ctx.compact).toHaveBeenCalledOnce();
    expect(ctx.ui.notify).toHaveBeenCalledWith(
      expect.stringContaining("accepts no arguments"),
      "warning",
    );
    expect(imports).toEqual([]);
  });

  // Ported: upstream also covered the settings/configure/changelog branches;
  // those commands were dropped with `pi-base/` and `changelog/` (design B2).
  it("loads only the requested cleanup implementation", async () => {
    const { memory, ctx } = await fixture();
    await memory.handler("cleanup", ctx);
    expect(imports).toEqual(["cleanup"]);
    expect(cleanup).toHaveBeenCalledWith(ctx);
    expect(ctx.compact).not.toHaveBeenCalled();
  });

  it("does not load the export pipeline before validation or its formatter for empty data", async () => {
    const { registerBlackholeExportCommand } = await import("../commands/blackhole-export.js");
    let command: any;
    registerBlackholeExportCommand({
      registerCommand: (_name: string, def: any) => {
        command = def;
      },
    } as any);
    const ctx = {
      cwd: "/project",
      ui: { notify: vi.fn() },
      sessionManager: { getSessionFile: () => undefined },
    };
    expect(imports).toEqual([]);
    await command.handler("out:invalid.txt", ctx);
    expect(imports).toEqual([]);
    await command.handler("", ctx);
    expect(imports).toEqual(["session-dir", "corpus"]);
    expect(ctx.ui.notify).toHaveBeenCalledWith(
      expect.stringContaining("No observational memory"),
      "warning",
    );
  });

  it.each(["days:0", "days:wat", "mode:foo"])(
    "loads nothing for parser-invalid args %s",
    async (args) => {
      const { registerBlackholeExportCommand } =
        await import("../commands/blackhole-export.js");
      let command: any;
      registerBlackholeExportCommand({
        registerCommand: (_name: string, def: any) => {
          command = def;
        },
      } as any);
      const ctx = {
        cwd: "/project",
        ui: { notify: vi.fn() },
        sessionManager: { getSessionFile: () => undefined },
      };
      await command.handler(args, ctx);
      expect(imports).toEqual([]);
      expect(ctx.ui.notify).toHaveBeenCalledWith(expect.stringContaining("Invalid"), "error");
    },
  );

  it("keeps both formatters unloaded on the windowed empty path", async () => {
    const { registerBlackholeExportCommand } = await import("../commands/blackhole-export.js");
    let command: any;
    registerBlackholeExportCommand({
      registerCommand: (_name: string, def: any) => {
        command = def;
      },
    } as any);
    const ctx = {
      cwd: "/project",
      ui: { notify: vi.fn() },
      sessionManager: { getSessionFile: () => undefined },
    };
    await command.handler("days:7 mode:timeline", ctx);
    expect(imports).toEqual(["session-dir", "corpus"]);
    expect(ctx.ui.notify).toHaveBeenCalledWith(
      expect.stringContaining("No observational memory"),
      "warning",
    );
  });
});
