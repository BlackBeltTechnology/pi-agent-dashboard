import { execFile } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { createServer, type Server } from "node:http";
import { createRequire } from "node:module";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const here = dirname(fileURLToPath(import.meta.url));
const tsxCli = createRequire(import.meta.url).resolve("tsx/cli");
const dispatch = join(here, "..", "dispatch.ts");

let server: Server;
let port: number;
let lastQuery = "";
const patch = `--- a/a.ts\n+++ b/a.ts\n${"+line\n".repeat(1200)}`; // ~7 KB, under the per-file cap

beforeAll(async () => {
  server = createServer((req, res) => {
    lastQuery = req.url ?? "";
    res.setHeader("content-type", "application/json");
    const files = [{ path: "a.ts", changes: [{ type: "edit", timestamp: 1 }], gitDiff: patch }];
    for (let i = 0; i < 7; i++) files.push({ path: `big${i}.ts`, changes: [{ type: "edit", timestamp: 1 }], gitDiff: patch });
    files.push({ path: "new.ts", changes: [{ type: "write", timestamp: 2, content: "export {};" } as never], gitDiff: undefined as never });
    res.end(JSON.stringify({ success: true, data: { isGitRepo: true, files } }));
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  port = (server.address() as AddressInfo).port;
});
afterAll(() => new Promise<void>((r) => server.close(() => r())));

function run(args: string[]): Promise<{ code: number; stdout: string }> {
  return new Promise((resolve) => {
    execFile(
      process.execPath,
      [tsxCli, dispatch, ...args],
      {
        cwd: here,
        maxBuffer: 10 * 1024 * 1024,
        env: { ...process.env, DASHBOARD_PORT: String(port), DASHBOARD_HOST: "127.0.0.1", HOME: mkdtempSync(join(tmpdir(), "ii-home-")) },
      },
      (err, stdout) => resolve({ code: err ? Number((err as { code?: number }).code ?? 1) : 0, stdout }),
    );
  });
}

describe("dispatch.ts report (real CLI against a stub dashboard)", () => {
  it("queries the given session and prints one complete JSON line with patches and event-only files", async () => {
    const { code, stdout } = await run(["report", "--change", "implement-it", "--session", "sess-123"]);
    expect(lastQuery).toBe("/api/session-diff?sessionId=sess-123");
    expect(code).toBe(0);
    expect(stdout.length).toBeGreaterThan(64 * 1024); // larger than a pipe buffer: must be fully flushed
    const r = JSON.parse(stdout.trim());
    expect(r.ok).toBe(true);
    expect(r.diff.files[0]).toEqual({ path: "a.ts", changes: 1, diff: patch });
    expect(r.diff.files.at(-1)).toEqual({ path: "new.ts", changes: 1, diff: "[write]\nexport {};" });
  }, 60_000);
});
