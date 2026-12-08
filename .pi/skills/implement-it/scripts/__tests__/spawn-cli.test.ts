import { execFile, execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import { createRequire } from "node:module";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { WebSocketServer } from "ws";

const here = dirname(fileURLToPath(import.meta.url));
const tsxCli = createRequire(import.meta.url).resolve("tsx/cli");
const dispatch = join(here, "..", "dispatch.ts");

/** Stub dashboard: ws-ticket mint + `/ws` bus answering spawn_session; records delivered prompts. */
let server: Server;
let port: number;
let delivered: string[];
let mode: "answer" | "silent";
let seq = 0;

beforeAll(async () => {
  server = createServer((req, res) => {
    res.setHeader("content-type", "application/json");
    res.end(JSON.stringify(req.url === "/api/ws-ticket" ? { success: true, data: { ticket: `t${seq++}` } } : { success: false }));
  });
  const wss = new WebSocketServer({ server, path: "/ws" });
  wss.on("connection", (ws) => {
    ws.send(JSON.stringify({ type: "sessions_snapshot", sessions: [] }));
    ws.on("message", (raw) => {
      const m = JSON.parse(String(raw));
      if (m.type !== "spawn_session" || mode === "silent") return;
      delivered.push(m.initialPrompt);
      const id = `sess-${seq++}`;
      ws.send(JSON.stringify({ type: "spawn_result", requestId: m.requestId, success: true }));
      // Late registration: hold the dispatch in flight long enough for a competitor to collide.
      setTimeout(
        () => ws.send(JSON.stringify({ type: "session_added", spawnRequestId: m.requestId, session: { id, cwd: m.cwd, status: "idle" } })),
        1500,
      );
    });
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  port = (server.address() as AddressInfo).port;
});
afterAll(() => new Promise<void>((r) => server.close(() => r())));

let repo: string;
let worktree: string;
beforeEach(() => {
  delivered = [];
  mode = "answer";
  repo = mkdtempSync(join(tmpdir(), "ii-repo-"));
  execFileSync("git", ["init", "-q", repo]);
  worktree = realpathSync(mkdtempSync(join(tmpdir(), "ii-wt-")));
});

function cli(args: string[]): Promise<Record<string, unknown>> {
  return new Promise((resolve) => {
    execFile(
      process.execPath,
      [tsxCli, dispatch, ...args],
      { cwd: repo, env: { ...process.env, DASHBOARD_PORT: String(port), DASHBOARD_HOST: "127.0.0.1", HOME: mkdtempSync(join(tmpdir(), "ii-home-")) } },
      (_err, stdout) => resolve(JSON.parse(stdout.trim() || "{}")),
    );
  });
}

async function promptFile(text: string): Promise<string> {
  const r = await cli(["prompt-file", "--change", "c"]);
  writeFileSync(r.path as string, text);
  return r.path as string;
}

const spawn = (file: string, extra: string[] = []) =>
  cli(["spawn", "--change", "c", "--cwd", worktree, "--prompt-file", file, "--delete-prompt-file", ...extra]);

describe("dispatch.ts spawn — two real CLI processes, same change", () => {
  it("the winner sends its own exact text, the loser keeps its file, a later retry sends the loser's text", async () => {
    const textA = "/ship-it\nHints: A — no trailing newline";
    const textB = "/opsx-apply\nPROMPT\nB with \"quotes\" and $HOME\n";
    const [fa, fb] = [await promptFile(textA), await promptFile(textB)];
    const [ra, rb] = await Promise.all([spawn(fa), spawn(fb)]);
    const results = [
      { r: ra, file: fa, text: textA },
      { r: rb, file: fb, text: textB },
    ];
    const winner = results.find((x) => x.r.ok === true);
    const loser = results.find((x) => x.r.ok !== true);
    expect(winner && loser).toBeTruthy();
    expect(loser?.r.code).toBe("dispatch_in_progress");
    expect(delivered).toEqual([winner?.text]);
    expect(existsSync(winner?.file as string)).toBe(false);
    expect(readFileSync(loser?.file as string, "utf8")).toBe(loser?.text);

    const retry = await spawn(loser?.file as string);
    expect(retry.ok).toBe(true);
    expect(delivered).toEqual([winner?.text, loser?.text]);
  }, 60_000);

  it("an unconfirmed spawn leaves a pending marker that blocks retries until reconcile", async () => {
    mode = "silent";
    const r1 = await spawn(await promptFile("first"), ["--spawn-timeout", "800"]);
    expect(r1).toMatchObject({ ok: false, code: "spawn_unconfirmed" });
    mode = "answer";
    const f2 = await promptFile("second");
    expect(await spawn(f2)).toMatchObject({ ok: false, code: "dispatch_in_progress" });
    expect(await cli(["reconcile", "--change", "c", "--cwd", worktree])).toMatchObject({ ok: true, cleared: true });
    expect(await spawn(f2)).toMatchObject({ ok: true });
    expect(delivered).toEqual(["second"]);
  }, 60_000);
});
