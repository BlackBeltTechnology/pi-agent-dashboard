// Forked from pi-blackhole v0.6.0 tests/recall-command-parity.test.ts (MIT, © 2026 k0valik).

import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { registerVccRecallCommand } from "../commands/vcc-recall.js";
import type { Entry } from "../om/ledger/types.js";
import { registerRecallTool } from "../tools/recall.js";

function setup(branch: Entry[]) {
  const dir = mkdtempSync(join(tmpdir(), "pi-recall-parity-"));
  const file = join(dir, "session.jsonl");
  writeFileSync(file, `${branch.map((entry) => JSON.stringify(entry)).join("\n")}\n`, "utf8");

  let tool: any;
  registerRecallTool({
    registerTool: (registered: any) => {
      tool = registered;
    },
  } as any);

  let handler: ((args: string, ctx: unknown) => Promise<void>) | undefined;
  const sent: string[] = [];
  const pi = {
    registerCommand: (_name: string, def: { handler: typeof handler }) => {
      handler = def.handler;
    },
    sendMessage: (message: { content: string }) => {
      sent.push(message.content);
    },
  };
  registerVccRecallCommand(pi as any);

  const sessionManager = {
    getSessionFile: () => file,
    getBranch: () => branch,
    getEntries: () => branch,
  };
  const ctx = { sessionManager, ui: { notify: () => {} } };

  return {
    dir,
    file,
    sessionManager,
    ctx,
    sent,
    runTool: async (params: Record<string, unknown>): Promise<string> => {
      const result = await tool.execute("call", params, undefined, undefined, ctx);
      return result.content[0].text as string;
    },
    runCommand: async (args: string): Promise<string> => {
      sent.length = 0;
      await handler!(args, ctx);
      return sent[0]!;
    },
  };
}

const message = (id: string, role: "user" | "assistant", content: unknown): Entry => ({
  type: "message",
  id,
  message: { role, content },
});

describe("recall command/tool parity", () => {
  it("returns the same scoped output for leading refs", async () => {
    const branch = [message("m0", "user", "token alpha"), message("m1", "assistant", "token beta")];
    const env = setup(branch);
    try {
      const tool = await env.runTool({ query: "#0 token" });
      const command = await env.runCommand("#0 token");
      expect(command).toBe(tool);
    } finally {
      rmSync(env.dir, { recursive: true, force: true });
    }
  });

  it("returns the same refs-only output", async () => {
    const branch = [message("m0", "user", "zero"), message("m1", "user", "one")];
    const env = setup(branch);
    try {
      const tool = await env.runTool({ refs: ["#1"] });
      const command = await env.runCommand("#1");
      expect(command).toBe(tool);
    } finally {
      rmSync(env.dir, { recursive: true, force: true });
    }
  });

  it("returns the same source:file aggregate", async () => {
    const branch = [
      message("m0", "assistant", [
        {
          type: "toolCall",
          id: "tc1",
          name: "write",
          arguments: { path: "src/a.ts", content: "hello" },
        },
      ]),
    ];
    const env = setup(branch);
    try {
      const tool = await env.runTool({ source: "file" });
      const command = await env.runCommand("source:file");
      expect(command).toBe(tool);
    } finally {
      rmSync(env.dir, { recursive: true, force: true });
    }
  });

  it("treats removed scope:and mode: tokens as literal search text", async () => {
    const branch = [message("m0", "user", "scope:all mode:file literal")];
    const env = setup(branch);
    try {
      const tool = await env.runTool({ query: "scope:all mode:file" });
      const command = await env.runCommand("scope:all mode:file");
      expect(command).toBe(tool);
      expect(command).toContain("literal");
    } finally {
      rmSync(env.dir, { recursive: true, force: true });
    }
  });
});
