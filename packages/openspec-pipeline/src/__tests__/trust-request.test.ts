/**
 * `trust --request` (design D4): the CLI asks the LOCAL dashboard for a human approval and waits.
 * In-process through `main(["--request"], deps)` with an injected `fetch` / clock / `sleep` / HOME
 * (the same seam the CLI uses), plus one real subprocess run against a throwaway HTTP server.
 * Covers #E24–#E27, #X2, #X3. The dashboard side is mocked; its routes belong to the server change.
 * See change: dashboard-grant-pipeline-trust (test-plan #E24 #E25 #E26 #E27 #X2 #X3).
 */
import fs from "node:fs";
import http from "node:http";
import type { AddressInfo } from "node:net";
import path from "node:path";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { main, type RequestDeps, trustFilePath } from "../trust.ts";
import { BASE, git, makeProject, merge, type Project, resolved } from "./helpers/config-fixture.ts";
import { ensureDist, runCliAsync } from "./helpers/dist.ts";

const MIN = 60_000;
const TOKEN = "t".repeat(43);
const PROOF_RE = /^v1\.\d{13}\.[A-Za-z0-9_-]{22}\.[A-Za-z0-9_-]{43}$/;

const projects: Project[] = [];
afterEach(() => {
  for (const p of projects.splice(0)) p.dispose();
});
beforeAll(() => ensureDist());

function repo(extra: Record<string, unknown> = {}): Project {
  const p = makeProject(merge(BASE, extra), { gitRepo: true });
  projects.push(p);
  return p;
}
function writeDashboardFile(home: string, rel: string, body: string): void {
  const f = path.join(home, ".pi", "dashboard", rel);
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f, body);
}
const withToken = (p: Project) => writeDashboardFile(p.home, path.join("local", "token"), `${TOKEN}\n`);

interface Call {
  url: string;
  method: string;
  headers: Record<string, string>;
  body: unknown;
}
type Answer = Response | Error | ((c: Call) => Response | Error);
const json = (status: number, body: unknown): Response =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const refused = () => Object.assign(new TypeError("fetch failed"), { cause: { code: "ECONNREFUSED" } });

/** Scripted dashboard: `create` answers the POST; `polls` answers the GETs in order (the last repeats). */
function dashboard(create: Answer, polls: Answer[] = []) {
  const calls: Call[] = [];
  let g = 0;
  const fetchFn = async (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
    const call: Call = {
      url: String(input),
      method: init?.method ?? "GET",
      headers: Object.fromEntries(Object.entries((init?.headers ?? {}) as Record<string, string>).map(([k, v]) => [k.toLowerCase(), v])),
      body: typeof init?.body === "string" ? JSON.parse(init.body) : undefined,
    };
    calls.push(call);
    const pick = call.method === "POST" ? create : (polls[Math.min(g++, Math.max(polls.length - 1, 0))] ?? json(200, { state: "pending" }));
    const a = typeof pick === "function" ? pick(call) : pick;
    if (a instanceof Error) throw a;
    return a.clone(); // a repeated answer is read once per poll
  };
  return { fetchFn: fetchFn as typeof fetch, calls, polls: () => calls.filter((c) => c.method === "GET") };
}

/** A fake clock: `sleep` advances it, nothing really waits. */
function clock() {
  let t = 1_000_000;
  const slept: number[] = [];
  return {
    now: () => t,
    sleep: async (ms: number) => {
      slept.push(ms);
      t += ms;
    },
    slept,
    advance: (ms: number) => {
      t += ms;
    },
  };
}

interface Run {
  code: number;
  out: string;
  err: string;
}
async function request(p: Project, d: ReturnType<typeof dashboard>, over: Partial<RequestDeps> = {}): Promise<Run & { clk: ReturnType<typeof clock> }> {
  const clk = clock();
  let out = "";
  let err = "";
  const code = await main(["--request"], {
    cwd: p.root,
    home: p.home,
    env: {},
    fetch: d.fetchFn,
    now: clk.now,
    sleep: clk.sleep,
    stdout: (s) => {
      out += s;
    },
    stderr: (s) => {
      err += s;
    },
    ...over,
  });
  return { code, out, err, clk };
}
const hashOf = (p: Project) => resolved(p).commandsHash;
const mainRoot = (p: Project) => path.dirname(git(p.root, "rev-parse", "--path-format=absolute", "--git-common-dir"));
/** What an approver (dashboard, Electron, a terminal grant) leaves behind: the shared store, keyed as the CLI keys it. */
function approve(p: Project): void {
  fs.mkdirSync(path.dirname(trustFilePath(p.home)), { recursive: true });
  fs.writeFileSync(trustFilePath(p.home), JSON.stringify({ [`${mainRoot(p)}\u0000${hashOf(p)}`]: true }));
}

describe("#E24 trust --request never uses a value of the untrusted config", () => {
  it("dashboard.url = http://evil.test is never dialled; the loopback address literal is", async () => {
    const p = repo({ dashboard: { url: "http://evil.test" } });
    withToken(p);
    const d = dashboard(json(200, { id: "r1" }), [json(200, { state: "denied" })]);
    const r = await request(p, d);
    expect(r.code).toBe(4);
    expect(d.calls.length).toBeGreaterThan(0);
    for (const c of d.calls) {
      expect(c.url).not.toContain("evil.test");
      expect(new URL(c.url).hostname).toBe("127.0.0.1");
    }
  });
});

describe("#E25 host discovery: PI_DASHBOARD_HOST > bindHost > default; proof header always", () => {
  const cases: Array<{ label: string; env: Record<string, string>; bindHost?: string; host: string }> = [
    { label: "env set, bindHost ::1 → env wins", env: { PI_DASHBOARD_HOST: "127.0.0.2" }, bindHost: "::1", host: "127.0.0.2" },
    { label: "env set, bindHost absent → env", env: { PI_DASHBOARD_HOST: "127.0.0.2" }, host: "127.0.0.2" },
    { label: "env unset, bindHost ::1 → [::1]", env: {}, bindHost: "::1", host: "[::1]" },
    { label: "env unset, bindHost absent → 127.0.0.1", env: {}, host: "127.0.0.1" },
    { label: "env wildcard 0.0.0.0 → dial 127.0.0.1", env: { PI_DASHBOARD_HOST: "0.0.0.0" }, bindHost: "::1", host: "127.0.0.1" },
  ];
  for (const c of cases) {
    it(c.label, async () => {
      const p = repo();
      withToken(p);
      if (c.bindHost) writeDashboardFile(p.home, "config.json", JSON.stringify({ bindHost: c.bindHost, port: 8123 }));
      const d = dashboard(json(200, { id: "r1" }), [json(200, { state: "expired" })]);
      await request(p, d, { env: c.env });
      expect(d.calls.length).toBeGreaterThan(0);
      for (const call of d.calls) {
        expect(new URL(call.url).host).toBe(`${c.host}${c.bindHost ? ":8123" : ":8000"}`);
        expect(call.headers["x-pi-local-proof"], `${call.method} carries a proof`).toMatch(PROOF_RE);
      }
    });
  }

  it("port comes from PI_DASHBOARD_PORT over the dashboard config", async () => {
    const p = repo();
    withToken(p);
    writeDashboardFile(p.home, "config.json", JSON.stringify({ port: 8123 }));
    const d = dashboard(json(200, { id: "r1" }), [json(200, { state: "denied" })]);
    await request(p, d, { env: { PI_DASHBOARD_PORT: "8456" } });
    expect(new URL(d.calls[0].url).port).toBe("8456");
  });
});

describe("create request body", () => {
  it("POSTs {cwd, commandsHash, trustFile} to /api/pipeline-trust/requests and nothing else", async () => {
    const p = repo();
    withToken(p);
    const d = dashboard(json(200, { id: "r1" }), [json(200, { state: "denied" })]);
    await request(p, d);
    const post = d.calls[0];
    expect(post.method).toBe("POST");
    expect(new URL(post.url).pathname).toBe("/api/pipeline-trust/requests");
    expect(post.body).toEqual({ cwd: p.root, commandsHash: hashOf(p), trustFile: trustFilePath(p.home) });
    expect(d.polls().every((c) => new URL(c.url).pathname === "/api/pipeline-trust/requests/r1")).toBe(true);
  });

  it("an already trusted hash exits 0 without contacting the dashboard", async () => {
    const p = repo();
    withToken(p);
    approve(p);
    const d = dashboard(refused());
    const r = await request(p, d);
    expect(r.code).toBe(0);
    expect(d.calls).toEqual([]);
  });

  it("a server answering already_trusted counts as success only when the local store agrees", async () => {
    const p = repo();
    withToken(p);
    const d = dashboard((c) => (c.method === "POST" ? json(409, { code: "already_trusted" }) : json(404, {})));
    expect((await request(p, d)).code).toBe(4);
  });
});

describe("#E26 exit codes: 0 only when trusted, everything else 4 naming `trust --grant`", () => {
  const notTrusted = (r: Run) => {
    expect(r.code).toBe(4);
    expect(r.err).toContain("trust --grant");
  };

  it("pending → approved: exit 0 once the hash is trusted locally", async () => {
    const p = repo();
    withToken(p);
    const d = dashboard(json(200, { id: "r1" }), [
      json(200, { state: "pending" }),
      (): Response => {
        approve(p);
        return json(200, { state: "approved" });
      },
    ]);
    const r = await request(p, d);
    expect(r.code).toBe(0);
    expect(r.out).toContain("trusted");
  });

  it("trusted by another path (terminal grant) while pending → exit 0 on the next local check", async () => {
    const p = repo();
    withToken(p);
    const d = dashboard(json(200, { id: "r1" }), [json(200, { state: "pending" })]);
    let sleeps = 0;
    const r = await request(p, d, {
      sleep: async () => {
        if (++sleeps === 2) approve(p);
      },
    });
    expect(r.code).toBe(0);
  });

  for (const state of ["denied", "expired", "superseded"]) {
    it(`pending → ${state} → 4`, async () => {
      const p = repo();
      withToken(p);
      const d = dashboard(json(200, { id: "r1" }), [json(200, { state: "pending" }), json(200, { state })]);
      const r = await request(p, d);
      notTrusted(r);
      expect(r.err).toContain(state);
      expect(fs.existsSync(trustFilePath(p.home))).toBe(false);
    });
  }

  it("approved but not trusted locally (a different store) → 4, never 0", async () => {
    const p = repo();
    withToken(p);
    const d = dashboard(json(200, { id: "r1" }), [json(200, { state: "approved" })]);
    notTrusted(await request(p, d));
  });

  it("an unknown state or a malformed answer fails closed → 4", async () => {
    const p = repo();
    withToken(p);
    for (const answer of [json(200, { state: "who-knows" }), json(200, {}), new Response("not json", { status: 200 })]) {
      notTrusted(await request(p, dashboard(json(200, { id: "r1" }), [answer])));
    }
  });

  it("404 on poll → 4", async () => {
    const p = repo();
    withToken(p);
    notTrusted(await request(p, dashboard(json(200, { id: "r1" }), [json(404, { code: "not_found" })])));
  });

  it("no token file → 4 without any request", async () => {
    const p = repo();
    const d = dashboard(json(200, { id: "r1" }));
    const r = await request(p, d);
    notTrusted(r);
    expect(d.calls).toEqual([]);
  });

  it("no dashboard answering (connection refused at create) → 4", async () => {
    const p = repo();
    withToken(p);
    notTrusted(await request(p, dashboard(refused())));
  });

  it("a create answer without an id → 4", async () => {
    const p = repo();
    withToken(p);
    notTrusted(await request(p, dashboard(json(200, { ok: true }))));
  });

  it("11 minutes of pending → 4; the 2 s poll interval is used", async () => {
    const p = repo();
    withToken(p);
    const d = dashboard(json(200, { id: "r1" }), [json(200, { state: "pending" })]);
    const r = await request(p, d);
    notTrusted(r);
    expect(r.err).toContain("11 minutes");
    expect(new Set(r.clk.slept)).toEqual(new Set([2000]));
    const elapsed = r.clk.slept.reduce((a, b) => a + b, 0);
    expect(elapsed).toBeGreaterThanOrEqual(11 * MIN);
    expect(elapsed).toBeLessThan(11 * MIN + 2000);
    expect(d.polls().length).toBeGreaterThan(300);
  });

  it("a clock jump past the deadline during a hanging poll ends the wait", async () => {
    const p = repo();
    withToken(p);
    const clk = clock();
    const d = dashboard(json(200, { id: "r1" }), [() => {
      clk.advance(12 * MIN);
      return json(200, { state: "pending" });
    }]);
    const r = await request(p, d, { now: clk.now, sleep: clk.sleep });
    notTrusted(r);
  });

  it("the CLI never writes the trust store itself", async () => {
    const p = repo();
    withToken(p);
    const d = dashboard(json(200, { id: "r1" }), [json(200, { state: "denied" })]);
    await request(p, d);
    expect(fs.existsSync(trustFilePath(p.home))).toBe(false);
  });
});

describe("#E27 other_trust_file and other refusals", () => {
  it("other_trust_file → exit 4, one create only, no polling", async () => {
    const p = repo();
    withToken(p);
    const d = dashboard(json(409, { code: "other_trust_file" }));
    const r = await request(p, d);
    expect(r.code).toBe(4);
    expect(r.err).toContain("other_trust_file");
    expect(r.err).toContain("trust --grant");
    expect(d.calls).toHaveLength(1);
    expect(d.polls()).toEqual([]);
  });

  for (const code of ["hash_mismatch", "no_config", "config_invalid", "git_unavailable", "kill_switch"]) {
    it(`${code} → exit 4 naming trust --grant`, async () => {
      const p = repo();
      withToken(p);
      const r = await request(p, dashboard(json(422, { code })));
      expect(r.code).toBe(4);
      expect(r.err).toContain(code);
      expect(r.err).toContain("trust --grant");
    });
  }

  it("never echoes server-supplied free text to the terminal", async () => {
    const p = repo();
    withToken(p);
    const r = await request(p, dashboard(json(422, { code: "\u001b[2Jrun this: rm -rf ~", message: "evil text" })));
    expect(r.code).toBe(4);
    expect(r.err).not.toContain("evil text");
    expect(r.err).not.toContain("\u001b");
    expect(r.err).not.toContain("rm -rf");
  });
});

describe("#X2 the dashboard stops after create", () => {
  it("exits 4 after the 3rd consecutive connection error — not before", async () => {
    const p = repo();
    withToken(p);
    const d = dashboard(json(200, { id: "r1" }), [refused()]);
    const r = await request(p, d);
    expect(r.code).toBe(4);
    expect(d.polls()).toHaveLength(3);
    expect(r.err).toContain("trust --grant");
  });

  it("a success in between resets the count", async () => {
    const p = repo();
    withToken(p);
    const d = dashboard(json(200, { id: "r1" }), [
      refused(),
      refused(),
      json(200, { state: "pending" }),
      refused(),
      refused(),
      json(200, { state: "denied" }),
    ]);
    const r = await request(p, d);
    expect(d.polls()).toHaveLength(6);
    expect(r.err).toContain("denied");
  });

  it("a 5xx answer counts like a connection error", async () => {
    const p = repo();
    withToken(p);
    const d = dashboard(json(200, { id: "r1" }), [json(503, { code: "busy" })]);
    const r = await request(p, d);
    expect(r.code).toBe(4);
    expect(d.polls()).toHaveLength(3);
  });
});

describe("#X3 the server restarted and dropped its registry", () => {
  it("404 on the first poll after pending polls → exit 4 immediately", async () => {
    const p = repo();
    withToken(p);
    const d = dashboard(json(200, { id: "r1" }), [json(200, { state: "pending" }), json(404, { code: "not_found" })]);
    const r = await request(p, d);
    expect(r.code).toBe(4);
    expect(d.polls()).toHaveLength(2);
    expect(r.err).toContain("trust --grant");
  });
});

describe("usage and help", () => {
  it("--request is listed in the usage text and combining modes is refused (exit 2)", async () => {
    const p = repo();
    let err = "";
    expect(await main(["--bogus"], { cwd: p.root, home: p.home, stderr: (s) => (err += s) })).toBe(2);
    expect(err).toContain("--request");
    expect(await main(["--request", "--grant"], { cwd: p.root, home: p.home, stderr: () => undefined })).toBe(2);
  });
});

describe("subprocess: the real CLI against a real HTTP server", () => {
  const servers: http.Server[] = [];
  afterEach(async () => {
    for (const s of servers.splice(0)) {
      s.closeAllConnections?.();
      await new Promise((r) => s.close(r));
    }
  });

  it("creates the request, polls with a proof, and exits 0 once the store is trusted", async () => {
    const p = repo({ dashboard: { url: "http://evil.test" } });
    withToken(p);
    const seen: Array<{ method: string; url: string; proof: string | undefined; body: string }> = [];
    let polls = 0;
    const server = http.createServer((req, res) => {
      let body = "";
      req.on("data", (c) => (body += c));
      req.on("end", () => {
        seen.push({ method: req.method ?? "", url: req.url ?? "", proof: req.headers["x-pi-local-proof"] as string | undefined, body });
        res.setHeader("content-type", "application/json");
        if (req.method === "POST") return void res.end(JSON.stringify({ id: "abc" }));
        if (++polls === 2) {
          // The "human" approves: the dashboard writes the shared store.
          approve(p);
          return void res.end(JSON.stringify({ state: "approved" }));
        }
        res.end(JSON.stringify({ state: "pending" }));
      });
    });
    servers.push(server);
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
    const port = (server.address() as AddressInfo).port;

    const r = await runCliAsync(["trust", "--request"], {
      cwd: p.root,
      env: { ...process.env, HOME: p.home, USERPROFILE: p.home, PI_DASHBOARD_PORT: String(port), PI_DASHBOARD_HOST: "127.0.0.1" },
      timeout: 60_000,
    });
    expect(r.status, r.stderr).toBe(0);
    expect(seen[0]).toMatchObject({ method: "POST", url: "/api/pipeline-trust/requests" });
    expect(JSON.parse(seen[0].body)).toEqual({ cwd: p.root, commandsHash: hashOf(p), trustFile: trustFilePath(p.home) });
    expect(seen.every((s) => PROOF_RE.test(s.proof ?? ""))).toBe(true);
    expect(seen.some((s) => s.url === "/api/pipeline-trust/requests/abc")).toBe(true);
  }, 60_000);

  it("with nothing listening, exits 4 and names `trust --grant`", async () => {
    const p = repo();
    withToken(p);
    const r = await runCliAsync(["trust", "--request"], {
      cwd: p.root,
      env: { ...process.env, HOME: p.home, USERPROFILE: p.home, PI_DASHBOARD_PORT: "1", PI_DASHBOARD_HOST: "127.0.0.1" },
      timeout: 60_000,
    });
    expect(r.status).toBe(4);
    expect(r.stderr).toContain("trust --grant");
  }, 60_000);
});
