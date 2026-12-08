/**
 * Test harness for the implement-it dispatcher CLI: runs the REAL `dispatch.ts`
 * through `tsx` against a stub dashboard (HTTP routes + optional `/ws` bus).
 * The entry path is resolved from this module, independent of the subprocess cwd.
 * See change: implement-it.
 */
import { execFile, execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { createServer, type IncomingMessage, type Server } from "node:http";
import { createRequire } from "node:module";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { type WebSocket, WebSocketServer } from "ws";

export const DISPATCH = fileURLToPath(new URL("../../../.pi/skills/pi-dashboard/scripts/implement-it/dispatch.ts", import.meta.url));
const TSX_CLI = createRequire(import.meta.url).resolve("tsx/cli");

export interface StubRequest {
  method: string;
  url: string;
  body: string;
}
export type Route = (req: StubRequest) => { status?: number; json: unknown } | undefined;
export type BusMessage = Record<string, unknown> & { type: string };
export interface BusOptions {
  /** Sessions in the `sessions_snapshot` sent on connect. */
  sessions?: () => unknown[];
  /** `false` = never send `sessions_snapshot` (a bus that accepts the socket and stalls). */
  snapshot?: boolean;
  /** Called for every client→server message; `send` replies on the same socket. */
  onMessage?: (msg: BusMessage, send: (m: unknown) => void) => void;
}
export interface Stub {
  port: number;
  /** Every HTTP request except the ws-ticket mint. */
  requests: StubRequest[];
  /** Every bus message the CLI sent. */
  busMessages: BusMessage[];
  close(): Promise<void>;
}

const readBody = (req: IncomingMessage): Promise<string> =>
  new Promise((resolve) => {
    let b = "";
    req.on("data", (c) => {
      b += c;
    });
    req.on("end", () => resolve(b));
  });

/** Unknown routes answer 404 `{success:false}`; `/api/ws-ticket` always mints a ticket. */
export async function startStub(route: Route = () => undefined, bus: BusOptions = {}): Promise<Stub> {
  const requests: StubRequest[] = [];
  const busMessages: BusMessage[] = [];
  let seq = 0;
  const server: Server = createServer(async (req, res) => {
    const r: StubRequest = { method: req.method ?? "GET", url: req.url ?? "", body: await readBody(req) };
    res.setHeader("content-type", "application/json");
    if (r.url === "/api/ws-ticket") {
      res.end(JSON.stringify({ success: true, data: { ticket: `t${seq++}` } }));
      return;
    }
    requests.push(r);
    const answer = route(r) ?? { status: 404, json: { success: false } };
    res.statusCode = answer.status ?? 200;
    res.end(typeof answer.json === "string" ? answer.json : JSON.stringify(answer.json));
  });
  const wss = new WebSocketServer({ server, path: "/ws" });
  wss.on("connection", (ws: WebSocket) => {
    if (bus.snapshot !== false) ws.send(JSON.stringify({ type: "sessions_snapshot", sessions: bus.sessions?.() ?? [] }));
    ws.on("message", (raw) => {
      const m = JSON.parse(String(raw)) as BusMessage;
      busMessages.push(m);
      bus.onMessage?.(m, (out) => ws.send(JSON.stringify(out)));
    });
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const port = (server.address() as AddressInfo).port;
  return {
    port,
    requests,
    busMessages,
    close: () =>
      new Promise<void>((r) => {
        for (const c of wss.clients) c.terminate();
        wss.close();
        server.close(() => r());
      }),
  };
}

export interface CliResult {
  code: number;
  stdout: string;
  json: Record<string, unknown>;
}

/** Git identity for temp repos: the test HOME is fresh, so no global config exists. */
export const GIT_ENV = {
  GIT_AUTHOR_NAME: "t",
  GIT_AUTHOR_EMAIL: "t@example.invalid",
  GIT_COMMITTER_NAME: "t",
  GIT_COMMITTER_EMAIL: "t@example.invalid",
};

export function runDispatch(args: string[], opts: { port: number; cwd: string }): Promise<CliResult> {
  return new Promise((resolve) => {
    execFile(
      process.execPath,
      [TSX_CLI, DISPATCH, ...args],
      {
        cwd: opts.cwd,
        maxBuffer: 10 * 1024 * 1024,
        env: {
          ...process.env,
          ...GIT_ENV,
          DASHBOARD_PORT: String(opts.port),
          DASHBOARD_HOST: "127.0.0.1",
          HOME: mkdtempSync(join(tmpdir(), "ii-home-")),
        },
      },
      (err, stdout) => {
        let json: Record<string, unknown> = {};
        try {
          json = JSON.parse(stdout.trim() || "{}");
        } catch {
          /* not one JSON line: the test asserts on stdout */
        }
        resolve({ code: err ? Number((err as { code?: number }).code ?? 1) : 0, stdout, json });
      },
    );
  });
}

const git = (cwd: string, args: string[]): string => execFileSync("git", args, { cwd, encoding: "utf8", env: { ...process.env, ...GIT_ENV } });

/** A temp repo with one empty commit, then a commit adding `openspec/changes/<change>/proposal.md`. */
export function repoWithChange(change: string): string {
  const repo = mkdtempSync(join(tmpdir(), "ii-repo-"));
  git(repo, ["init", "-q"]);
  git(repo, ["commit", "-q", "--allow-empty", "-m", "base"]);
  const p = join(repo, "openspec", "changes", change, "proposal.md");
  mkdirSync(dirname(p), { recursive: true });
  writeFileSync(p, "# proposal\n");
  git(repo, ["add", "."]);
  git(repo, ["commit", "-q", "-m", "plan"]);
  return repo;
}

export { git as gitIn };
