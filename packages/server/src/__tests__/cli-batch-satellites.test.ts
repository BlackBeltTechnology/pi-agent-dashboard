/**
 * Consolidated cli tiny satellite tests (merged from 4 files).
 */
import { classifyArgv, cmdApi, cmdForeground, cmdRestart, cmdTokenCreate } from "../cli.js";
import { type PortClassification } from "../lifecycle/classify-dashboard-port.js";
import { type ServerConfig } from "../server.js";
import http from "node:http";
import { type AddressInfo } from "node:net";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

describe("cli-api", () => {
/**
 * `pi-dashboard api <METHOD> <path>` — a shell-friendly, proof-minting REST call — and the
 * subcommand-word scan that dispatches it.
 * See change: close-container-loopback-impersonation (D4; test-plan #E16, #E17, #E18).
 */

interface Seen {
  method: string;
  url: string;
  headers: http.IncomingHttpHeaders;
  body: string;
}
const servers: http.Server[] = [];
afterEach(async () => {
  await Promise.all(servers.splice(0).map((s) => new Promise((r) => s.close(() => r(undefined)))));
});

/** A recording loopback server answering with `reply`. */
async function fake(reply: (req: http.IncomingMessage, res: http.ServerResponse) => void): Promise<{ port: number; seen: Seen[] }> {
  const seen: Seen[] = [];
  const server = http.createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (c: Buffer) => chunks.push(c));
    req.on("end", () => {
      seen.push({ method: req.method ?? "", url: req.url ?? "", headers: req.headers, body: Buffer.concat(chunks).toString() });
      reply(req, res);
    });
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  servers.push(server);
  return { port: (server.address() as AddressInfo).port, seen };
}

function run(argv: string[], port: number) {
  const out: string[] = [];
  const err: string[] = [];
  return cmdApi(argv, { port, host: "127.0.0.1" }, { out: (t) => out.push(t), err: (l) => err.push(l), localToken: "tok-for-api-tests", timeoutMs: 5000 }).then((code) => ({ code, out, err }));
}

describe("E16 — path rule: only a same-origin path is ever sent", () => {
  it.each([
    ["/api/health", true],
    ["/api/file?path=a", true],
    ["api/health", false],
    ["//evil.example/x", false],
    ["/\\evil", false],
    ["https://x/api", false],
    ["/a\u0007", false],
    ["/a#b", false],
  ])("%j → sent=%s", async (target, sent) => {
    const { port, seen } = await fake((_q, res) => res.end("{}"));
    const { code, err } = await run(["GET", target], port);
    if (sent) {
      expect(code).toBe(0);
      expect(seen).toHaveLength(1);
      expect(seen[0]?.url).toBe(target);
    } else {
      expect(code).toBe(2);
      expect(seen).toHaveLength(0);
      expect(err.join("\n")).toContain("usage:");
    }
  });

  it("carries a proof bound to this method + target, and never the raw token", async () => {
    const { port, seen } = await fake((_q, res) => res.end("{}"));
    await run(["POST", "/api/restart", "--data", '{"dev":true}'], port);
    expect(seen[0]?.method).toBe("POST");
    expect(seen[0]?.headers["x-pi-local-proof"]).toMatch(/^v1\./);
    expect(JSON.stringify(seen[0]?.headers).toLowerCase()).not.toContain("x-pi-local-token");
    expect(seen[0]?.headers["content-type"]).toBe("application/json");
    expect(JSON.parse(seen[0]?.body ?? "")).toEqual({ dev: true });
  });

  it("an unsupported method, a missing path, a third positional and non-JSON --data are usage errors with nothing sent", async () => {
    const { port, seen } = await fake((_q, res) => res.end("{}"));
    for (const argv of [["TRACE", "/x"], ["GET"], ["GET", "/x", "/y"], ["POST", "/x", "--data", "{not json"], []]) {
      expect((await run(argv, port)).code, JSON.stringify(argv)).toBe(2);
    }
    expect(seen).toHaveLength(0);
  });
});

describe("E17 — exit codes", () => {
  it("2xx → 0 with the body on stdout; 404 → 1 with the body on stderr; not listening → 2 naming the server", async () => {
    const ok = await fake((_q, res) => res.end('{"ok":true}'));
    const a = await run(["GET", "/x"], ok.port);
    expect(a).toMatchObject({ code: 0, out: ['{"ok":true}'], err: [] });

    const missing = await fake((_q, res) => {
      res.statusCode = 404;
      res.end('{"error":"nope"}');
    });
    const b = await run(["GET", "/x"], missing.port);
    expect(b.code).toBe(1);
    expect(b.out).toEqual([]);
    expect(b.err.join("\n")).toContain("nope");

    const dead = await fake((_q, res) => res.end());
    const closedPort = dead.port;
    await new Promise((r) => servers[servers.length - 1]!.close(() => r(undefined)));
    const c = await run(["GET", "/x"], closedPort);
    expect(c.code).toBe(2);
    expect(c.err.join("\n")).toMatch(/not running/);
  });

  it("a 302 to another origin is not followed: exit 1, and the target receives no request", async () => {
    const evil = await fake((_q, res) => res.end("pwned"));
    const redirecting = await fake((_q, res) => {
      res.statusCode = 302;
      res.setHeader("location", `http://127.0.0.1:${evil.port}/stolen`);
      res.end();
    });
    const r = await run(["GET", "/x"], redirecting.port);
    expect(r.code).toBe(1);
    expect(redirecting.seen).toHaveLength(1);
    expect(evil.seen).toHaveLength(0);
  });
});

describe("E18 — one scan finds the subcommand word", () => {
  it.each([
    [["--port", "9000", "api", "GET", "/x"], { kind: "command", word: "api" }],
    [["frobnicate"], { kind: "unknown", word: "frobnicate" }],
    [["--port", "9000"], { kind: "none" }],
    [["token", "list"], { kind: "command", word: "token" }],
    [["pair"], { kind: "command", word: "pair" }],
    [["api"], { kind: "command", word: "api" }],
    [["--port", "9000", "stop", "--force"], { kind: "subcommand", word: "stop" }],
    [["--host", "0.0.0.0", "login", "--local"], { kind: "command", word: "login" }],
    [["open", "--url", "http://127.0.0.1:8000", "--print"], { kind: "subcommand", word: "open" }],
    [["service", "exec", "x"], { kind: "command", word: "service" }],
    [["--dev", "--no-tunnel"], { kind: "none" }],
  ])("%j → %j", (argv, want) => {
    expect(classifyArgv(argv)).toMatchObject(want);
  });

  it("a flag VALUE is never mistaken for the word (--port 9000 api …, --url http://… open)", () => {
    expect(classifyArgv(["--pi-port", "9999", "--port", "8000", "status"])).toMatchObject({ kind: "subcommand", word: "status" });
    expect(classifyArgv(["--url", "http://127.0.0.1:8000", "open"])).toMatchObject({ kind: "subcommand", word: "open" });
  });
});
});

describe("cli-foreground-failure", () => {
/**
 * Bare `pi-dashboard` (foreground): classify the port ONCE, only after a failed
 * start, and exit 1 in every failure case.
 * See change: fix-cli-control-electron-server (test-plan #P1, #X3, #X4, #X5; design D5).
 */

const cfg = { port: 18555, piPort: 18556 } as ServerConfig;

let out: string[];
let err: string[];
beforeEach(() => {
  out = [];
  err = [];
  vi.spyOn(console, "log").mockImplementation((...a) => { out.push(a.join(" ")); });
  vi.spyOn(console, "error").mockImplementation((...a) => { err.push(a.map(String).join(" ")); });
});
afterEach(() => vi.restoreAllMocks());

function run(runForeground: () => Promise<void>, verdict: PortClassification) {
  const classify = vi.fn(async () => verdict);
  const exit = vi.fn();
  return cmdForeground(cfg, { runForeground, classify, exit }).then(() => ({ classify, exit }));
}

describe("cmdForeground", () => {
  it("P1: a successful start never classifies and never exits", async () => {
    const { classify, exit } = await run(async () => {}, { kind: "free" });
    expect(classify).not.toHaveBeenCalled();
    expect(exit).not.toHaveBeenCalled();
  });

  it("X3: HTTP EADDRINUSE while the desktop app's server answers → already-running verdict, exit 1", async () => {
    const { classify, exit } = await run(
      async () => { throw Object.assign(new Error("listen EADDRINUSE"), { code: "EADDRINUSE" }); },
      { kind: "owned", pid: 77, launchSource: "electron", bootParentAlive: true, bootParentPid: 5 },
    );
    expect(classify).toHaveBeenCalledTimes(1);
    expect(out.join("\n")).toContain("Dashboard server is already running (pid 77)");
    expect(out.join("\n")).toMatch(/desktop app/i);
    expect(err.join("\n")).not.toContain("Failed to start dashboard");
    expect(exit).toHaveBeenCalledTimes(1);
    expect(exit).toHaveBeenCalledWith(1);
  });

  it("X4: gateway wrapper error (EADDRINUSE in cause) on a foreign-held port → port-conflict lines, exit 1", async () => {
    const { exit } = await run(
      async () => { throw new Error("gateway fallback failed", { cause: { code: "EADDRINUSE" } }); },
      { kind: "conflict" },
    );
    expect(err.join("\n")).toContain("is occupied by another service");
    expect(exit).toHaveBeenCalledTimes(1);
    expect(exit).toHaveBeenCalledWith(1);
  });

  it("X5: an unrelated failure on a free port → generic message with the error, exit 1", async () => {
    const { exit } = await run(async () => { throw new Error("boom"); }, { kind: "free" });
    const e = err.join("\n");
    expect(e).toContain("Failed to start dashboard:");
    expect(e).toContain("boom");
    expect(exit).toHaveBeenCalledTimes(1);
    expect(exit).toHaveBeenCalledWith(1);
  });

  it("a classifier that itself throws falls back to the generic message, exit 1", async () => {
    const exit = vi.fn();
    await cmdForeground(cfg, {
      runForeground: async () => { throw new Error("boom"); },
      classify: async () => { throw new Error("probe died"); },
      exit,
    });
    expect(err.join("\n")).toContain("Failed to start dashboard:");
    expect(exit).toHaveBeenCalledWith(1);
  });
});
});

describe("cli-restart", () => {
/**
 * Tests for `cmdRestart` — `pi-dashboard restart` delegates to `/api/restart`
 * when the dashboard is up, falls back to local stop/start when it is not.
 * See change: fix-restart-bridge-auto-start-race.
 */

function makeConfig(overrides: Partial<ServerConfig> = {}): ServerConfig {
  return {
    port: 8000,
    piPort: 9999,
    dev: false,
    autoShutdown: false,
    shutdownIdleSeconds: 0,
    tunnel: false,
    maxWsBufferBytes: 0,
    ...overrides,
  } as ServerConfig;
}

describe("cmdRestart", () => {
  it("delegates to /api/restart when dashboard is running", async () => {
    const fetchImpl = vi.fn(async () => ({ ok: true, status: 200, text: async () => "" })) as unknown as typeof fetch;
    const cmdStopImpl = vi.fn(async () => {});
    const cmdStartImpl = vi.fn(async () => {});
    const isDashboardRunning = vi.fn(async () => ({ running: true }));

    await cmdRestart(makeConfig({ dev: true }), { isDashboardRunning, fetchImpl, cmdStopImpl, cmdStartImpl });

    expect(fetchImpl).toHaveBeenCalledTimes(1);
    const [url, init] = (fetchImpl as any).mock.calls[0];
    expect(url).toBe("http://127.0.0.1:8000/api/restart");
    expect(init.method).toBe("POST");
    expect(init.headers["X-Pi-Local-Proof"]).toBeTruthy();
    expect(JSON.stringify(init.headers).toLowerCase()).not.toContain("x-pi-local-token");
    expect(JSON.parse(init.body)).toEqual({ dev: true });
    expect(cmdStopImpl).not.toHaveBeenCalled();
    expect(cmdStartImpl).not.toHaveBeenCalled();
  });

  it("falls back to cmdStop + cmdStart when dashboard is NOT running", async () => {
    const fetchImpl = vi.fn() as unknown as typeof fetch;
    const cmdStopImpl = vi.fn(async () => {});
    const cmdStartImpl = vi.fn(async () => {});
    const isDashboardRunning = vi.fn(async () => ({ running: false }));

    await cmdRestart(makeConfig(), { isDashboardRunning, fetchImpl, cmdStopImpl, cmdStartImpl });

    expect(fetchImpl).not.toHaveBeenCalled();
    expect(cmdStopImpl).toHaveBeenCalledTimes(1);
    expect(cmdStartImpl).toHaveBeenCalledTimes(1);
  });

  // E18: the fallback hands the SAME config to stop and never a force flag.
  it("passes the restart config (only) to the stop fallback", async () => {
    const cmdStopImpl = vi.fn(async (_cfg: ServerConfig) => {});
    const cmdStartImpl = vi.fn(async () => {});
    const isDashboardRunning = vi.fn(async () => ({ running: false }));
    const C = makeConfig({ port: 18555 });
    await cmdRestart(C, { isDashboardRunning, fetchImpl: vi.fn() as unknown as typeof fetch, cmdStopImpl, cmdStartImpl });
    expect(cmdStopImpl.mock.calls[0]).toHaveLength(1);
    expect(cmdStopImpl.mock.calls[0][0]).toBe(C);
  });

  // X7: a non-dashboard holder is not killed by restart's fallback; start reports it.
  it("fallback does not kill a foreign port holder", async () => {
    const { cmdStop } = await import("../cli.js");
    const killProcess = vi.fn(async () => true);
    const cmdStartImpl = vi.fn(async () => {});
    const C = makeConfig({ port: 18555, piPort: 18556 });
    await cmdRestart(C, {
      isDashboardRunning: vi.fn(async () => ({ running: false, portConflict: true })) as any,
      fetchImpl: vi.fn() as unknown as typeof fetch,
      cmdStopImpl: (cfg) =>
        cmdStop(cfg, {}, {
          findPortHolders: () => [777],
          killProcess,
          readPid: () => null,
          collectOwnedPids: async () => new Set(),
        }),
      cmdStartImpl,
    });
    expect(killProcess).not.toHaveBeenCalled();
    expect(cmdStartImpl).toHaveBeenCalledWith(C);
  });

  it("falls back to local stop/start when /api/restart returns non-2xx", async () => {
    const fetchImpl = vi.fn(async () => ({ ok: false, status: 500, text: async () => "boom" })) as unknown as typeof fetch;
    const cmdStopImpl = vi.fn(async () => {});
    const cmdStartImpl = vi.fn(async () => {});
    const isDashboardRunning = vi.fn(async () => ({ running: true }));

    await cmdRestart(makeConfig(), { isDashboardRunning, fetchImpl, cmdStopImpl, cmdStartImpl });

    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(cmdStopImpl).toHaveBeenCalledTimes(1);
    expect(cmdStartImpl).toHaveBeenCalledTimes(1);
  });

  it("falls back to local stop/start when fetch throws", async () => {
    const fetchImpl = vi.fn(async () => { throw new Error("ECONNREFUSED"); }) as unknown as typeof fetch;
    const cmdStopImpl = vi.fn(async () => {});
    const cmdStartImpl = vi.fn(async () => {});
    const isDashboardRunning = vi.fn(async () => ({ running: true }));

    await cmdRestart(makeConfig(), { isDashboardRunning, fetchImpl, cmdStopImpl, cmdStartImpl });

    expect(cmdStopImpl).toHaveBeenCalledTimes(1);
    expect(cmdStartImpl).toHaveBeenCalledTimes(1);
  });
});
});

describe("cli-token", () => {
/**
 * E29/X9 (test-plan expand-mcp-tiered-surface) — `pi-dashboard token create`.
 * See change: expand-mcp-tiered-surface (D8).
 */

function sink() {
  const lines: string[] = [];
  return { lines, fn: (l: string) => lines.push(l) };
}

const okJson = (data: unknown) => ({ ok: true, status: 200, json: async () => ({ success: true, data }) });

function fetchFor(urls: string[]) {
  return vi.fn(async (input: unknown) => {
    const url = String(input);
    if (url.endsWith("/api/paired-devices")) {
      return okJson({ device: { id: "d", label: "ci", source: "manual", tier: "control" }, token: "tok_abc" });
    }
    if (url.endsWith("/api/pair/reachable-urls")) return okJson(urls);
    throw new Error(`unexpected ${url}`);
  }) as unknown as typeof fetch;
}

describe("E29 — CLI token create", () => {
  it("prints the token once and one snippet per reachable URL", async () => {
    const out = sink();
    const err = sink();
    const code = await cmdTokenCreate(
      ["create", "--label", "ci", "--tier", "control"],
      { port: 8000 },
      {
        fetchImpl: fetchFor(["https://a.share.zrok.io", "http://192.168.1.4:8000"]),
        localToken: "lt",
        out: out.fn,
        err: err.fn,
      },
    );
    expect(code).toBe(0);
    expect(out.lines.filter((l) => l === "tok_abc")).toHaveLength(1);
    const snippets = out.lines.filter((l) => l.startsWith("claude mcp add"));
    expect(snippets).toHaveLength(2);
    expect(snippets[0]).toContain("https://a.share.zrok.io/mcp");
    expect(err.lines).toHaveLength(0);
  });

  it("E22: every request carries a fresh X-Pi-Local-Proof and never the raw token", async () => {
    const seen: Array<{ url: string; headers: Record<string, string> }> = [];
    const fetchImpl = vi.fn(async (input: unknown, init?: RequestInit) => {
      seen.push({ url: String(input), headers: (init?.headers ?? {}) as Record<string, string> });
      if (String(input).endsWith("/api/paired-devices")) return okJson({ device: {}, token: "tok_abc" });
      return okJson(["https://a.example"]);
    }) as unknown as typeof fetch;
    await cmdTokenCreate(["create", "--label", "ci"], { port: 8000 }, { fetchImpl, localToken: "lt", out: () => {}, err: () => {} });
    expect(seen).toHaveLength(2);
    expect(seen.every((r) => r.url.startsWith("http://127.0.0.1:8000/"))).toBe(true);
    expect(seen.every((r) => r.headers["X-Pi-Local-Proof"])).toBe(true);
    expect(JSON.stringify(seen).toLowerCase()).not.toContain("x-pi-local-token");
    const nonces = seen.map((r) => r.headers["X-Pi-Local-Proof"].split(".")[2]);
    expect(new Set(nonces).size).toBe(2);
  });

  it("--url overrides reachability with a single snippet", async () => {
    const out = sink();
    const calls: string[] = [];
    const fetchImpl = vi.fn(async (input: unknown) => {
      calls.push(String(input));
      if (String(input).endsWith("/api/paired-devices")) return okJson({ device: {}, token: "tok_abc" });
      throw new Error("should not call reachable-urls");
    }) as unknown as typeof fetch;
    const code = await cmdTokenCreate(
      ["create", "--label", "ci", "--url", "https://x.share.zrok.io/"],
      { port: 8000 },
      { fetchImpl, localToken: "lt", out: out.fn, err: sink().fn },
    );
    expect(code).toBe(0);
    const snippets = out.lines.filter((l) => l.startsWith("claude mcp add"));
    expect(snippets).toHaveLength(1);
    expect(snippets[0]).toContain("https://x.share.zrok.io/mcp");
    expect(calls.some((u) => u.endsWith("/api/pair/reachable-urls"))).toBe(false);
  });

  it("--tier without --label is a usage error (exit 2, no fetch)", async () => {
    const err = sink();
    const fetchImpl = vi.fn() as unknown as typeof fetch;
    const code = await cmdTokenCreate(["create", "--tier", "control"], { port: 8000 }, {
      fetchImpl,
      localToken: "lt",
      out: sink().fn,
      err: err.fn,
    });
    expect(code).toBe(2);
    expect(fetchImpl).not.toHaveBeenCalled();
    expect(err.lines.join("\n")).toMatch(/usage/i);
  });
});

describe("X9 — no running dashboard", () => {
  it("a refused connection exits non-zero with a 'not running' message and no token", async () => {
    const out = sink();
    const err = sink();
    const fetchImpl = vi.fn(async () => {
      throw new Error("ECONNREFUSED");
    }) as unknown as typeof fetch;
    const code = await cmdTokenCreate(["create", "--label", "x"], { port: 8000 }, {
      fetchImpl,
      localToken: "lt",
      out: out.fn,
      err: err.fn,
    });
    expect(code).not.toBe(0);
    expect(err.lines.join("\n")).toMatch(/dashboard not running/i);
    expect(out.lines.join("\n")).not.toContain("tok_");
  });
});
});
