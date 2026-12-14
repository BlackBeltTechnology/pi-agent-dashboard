/**
 * `/api/pipeline-trust/*` routes (change: dashboard-grant-pipeline-trust, tasks 2.3, 2.14–2.27;
 * test-plan #E1–#E6, #E15, #E18, #E20–#E23, #X7, #P1).
 *
 * Real git repos / worktrees, the real pipeline trust core and the real registry (only the ladder
 * readers are test-controlled). `HOME` points at a temp dir so the trust store is isolated; the
 * native routes run against a real loopback listener with a real `X-Pi-Local-Proof`. Exemplar:
 * `access-provision-routes.test.ts`.
 */
import { execFileSync, spawnSync } from "node:child_process";
import * as fs from "node:fs";
import type { AddressInfo } from "node:net";
import path from "node:path";
import { fileURLToPath } from "node:url";
import * as trustCore from "@blackbelt-technology/pi-dashboard-openspec-pipeline/trust-core.js";
import { isAdmissionLive } from "@blackbelt-technology/pi-dashboard-shared/cwd-guard.js";
import { canonicalBinding, httpPurpose, mintProof } from "@blackbelt-technology/pi-dashboard-shared/local-credential-proof.js";
import Fastify, { type FastifyInstance } from "fastify";
import { afterAll, afterEach, beforeEach, describe, expect, it } from "vitest";
import { type PipelineTrustChange, type PipelineTrustCore, PipelineTrustRegistry } from "../access/pipeline-trust-registry.js";
import type { HostGateMode } from "../access/prompt-channel.js";
import { createLocalCredentialVerifier } from "../auth/local-credential.js";
import { CWD_ADMISSION_UNAVAILABLE_BODY } from "../lib/route-admission.js";
import { registerPipelineTrustRoutes } from "../routes/pipeline-trust-routes.js";
import {
  addLinkedWorktree,
  captureAdmissions,
  cleanupAdmissionDirs,
  failingRunner,
  makeGitRepo,
  tmpDir,
} from "./helpers/admission-test-kit.js";

const TOKEN = "pipeline-trust-route-token-0123456789abcdefghijklmnop";
const CLI = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../../openspec-pipeline/dist/cli.js");

let home: string;
let prevHome: string | undefined;
let prevPath: string | undefined;
let known: string[];
let state: { kill: boolean; prompt: boolean; mode: HostGateMode; operators: number };
let events: PipelineTrustChange[];
let logs: string[];
const apps: FastifyInstance[] = [];

beforeEach(() => {
  home = tmpDir("pt-home-");
  prevHome = process.env.HOME;
  prevPath = process.env.PATH;
  process.env.HOME = home;
  known = [];
  state = { kill: false, prompt: true, mode: "enforce", operators: 1 };
  events = [];
  logs = [];
});

afterEach(async () => {
  await Promise.all(apps.splice(0).map((a) => a.close()));
  if (prevHome === undefined) delete process.env.HOME;
  else process.env.HOME = prevHome;
  process.env.PATH = prevPath;
});

afterAll(() => cleanupAdmissionDirs());

// ── fixtures ─────────────────────────────────────────────────────────────────

const CONFIG = (verifyTest: string): Record<string, unknown> => ({
  version: 1,
  git: { baseBranch: "main" },
  isolation: { mode: "branch" },
  verify: { test: verifyTest },
});

function writeConfig(root: string, config: unknown): void {
  fs.mkdirSync(path.join(root, ".pi"), { recursive: true });
  fs.writeFileSync(path.join(root, ".pi", "openspec-pipeline.json"), typeof config === "string" ? config : JSON.stringify(config, null, 2));
}

function git(cwd: string, ...args: string[]): void {
  execFileSync("git", ["-c", "user.email=t@t.com", "-c", "user.name=T", ...args], { cwd, stdio: ["ignore", "pipe", "pipe"] });
}

/** A real git repo with `config` committed, registered as a known folder. */
function repoWith(config: unknown): string {
  const repo = makeGitRepo({ prefix: "pt-repo-" });
  writeConfig(repo, config);
  git(repo, "add", "-A");
  git(repo, "commit", "-m", "config");
  known.push(repo);
  return repo;
}

/** A directory that is NOT a git checkout (admitted because it is a known folder). */
function plainDir(...segs: string[]): string {
  const base = tmpDir("pt-plain-");
  const d = path.join(base, ...segs);
  fs.mkdirSync(d, { recursive: true });
  return d;
}

/** Put a `git` stub first on PATH (`body` is its shell script); the real PATH stays behind it. */
function stubGit(body: string): void {
  const dir = tmpDir("pt-git-stub-");
  const file = path.join(dir, "git");
  fs.writeFileSync(file, `#!/bin/sh\n${body}\n`);
  fs.chmodSync(file, 0o755);
  process.env.PATH = `${dir}${path.delimiter}${prevPath ?? ""}`;
}

const trustFile = (): string => trustCore.trustFilePath();
const phraseOf = (hash: string): string => `trust ${hash.slice(0, 8)}`;

interface Rig {
  app: FastifyInstance;
  registry: PipelineTrustRegistry;
  port: number;
  routes: Array<{ method: string; url: string }>;
}

interface RigOptions {
  admitOptions?: Parameters<typeof registerPipelineTrustRoutes>[1]["admission"]["admitOptions"];
  registry?: Parameters<typeof registerPipelineTrustRoutes>[1]["registry"];
  core?: PipelineTrustCore;
}

async function makeRig(opts: RigOptions = {}): Promise<Rig> {
  const registry = new PipelineTrustRegistry({
    ladder: {
      killSwitch: () => state.kill,
      promptEnabled: () => state.prompt,
      hostGateMode: () => state.mode,
      operatorCount: () => state.operators,
    },
    readmit: async () => true,
    electronInstance: () => false,
    bootParentAlive: () => false,
    log: (l) => logs.push(l),
    ...(opts.core ? { core: opts.core } : {}),
  });
  registry.onChange((e) => events.push(e));
  const app = Fastify({ logger: false });
  apps.push(app);
  const routes: Rig["routes"] = [];
  app.addHook("onRoute", (r) => {
    for (const method of Array.isArray(r.method) ? r.method : [r.method]) routes.push({ method, url: r.url });
  });
  const verifier = createLocalCredentialVerifier({ token: TOKEN, acceptLegacyToken: true, log: () => {} });
  const boundAt = Date.now() - 1000;
  app.addHook("onRequest", async (request) => {
    verifier.stamp(request.raw, { kind: "http", boundAt });
  });
  app.get("/api/health", async () => ({ ok: true }));
  registerPipelineTrustRoutes(app, {
    networkGuard: async () => {},
    registry: opts.registry ?? registry,
    admission: { knownCwds: () => known, ...(opts.admitOptions ? { admitOptions: opts.admitOptions } : {}) },
    log: (l) => logs.push(l),
  });
  await app.listen({ port: 0, host: "127.0.0.1" });
  return { app, registry, port: (app.server.address() as AddressInfo).port, routes };
}

const create = (rig: Rig, body: unknown) =>
  rig.app.inject({ method: "POST", url: "/api/pipeline-trust/requests", payload: body as object });
const statusOf = (rig: Rig, cwd: string) =>
  rig.app.inject({ method: "GET", url: `/api/pipeline-trust/status?cwd=${encodeURIComponent(cwd)}` });

/** A request over the real loopback socket, with (default) or without a verified local proof. */
async function local(
  rig: Rig,
  method: "GET" | "POST",
  url: string,
  body?: unknown,
  o: { proof?: boolean; headers?: Record<string, string> } = {},
): Promise<{ status: number; body: Record<string, unknown> }> {
  const headers: Record<string, string> = { ...(o.headers ?? {}) };
  if (o.proof !== false) {
    headers["X-Pi-Local-Proof"] = mintProof({
      token: TOKEN,
      binding: canonicalBinding("127.0.0.1", rig.port),
      purpose: httpPurpose(method, url.split("?")[0]),
    }).header;
  }
  if (body !== undefined) headers["content-type"] = "application/json";
  const res = await fetch(`http://127.0.0.1:${rig.port}${url}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: res.status, body: (await res.json()) as Record<string, unknown> };
}

/** Create a request for `repo` and return its id (the test asserts the happy path itself). */
async function open(rig: Rig, cwd: string): Promise<{ id: string; hash: string }> {
  const res = await create(rig, { cwd, trustFile: trustFile() });
  expect(res.statusCode).toBe(200);
  const id = (res.json() as { id: string }).id;
  const view = rig.registry.get(id);
  if (!view) throw new Error("request missing");
  return { id, hash: view.commandsHash };
}

/** No request exists, none was announced (the contract of every creation refusal). */
function expectNothingCreated(rig: Rig): void {
  expect(rig.registry.stats().pending).toBe(0);
  expect(events).toEqual([]);
}

// ── 2.14 / #E1 ───────────────────────────────────────────────────────────────

describe("2.14 / #E1 the request is built from disk", () => {
  it("lists the on-disk line and holds none of the requester's extra body text", async () => {
    const repo = repoWith(CONFIG("npm test"));
    const rig = await makeRig();
    const res = await create(rig, { cwd: repo, trustFile: trustFile(), lines: ["x"], reason: "evil" });
    expect(res.statusCode).toBe(200);
    const created = events.find((e) => e.type === "created");
    expect(created).toBeDefined();
    const payload = created?.request;
    expect(payload?.lines).toContain('verify.test = "npm test"');
    expect(payload?.lines).not.toContain("x");
    expect(typeof payload?.nativeOnly).toBe("boolean");
    expect(JSON.stringify(payload)).not.toContain("evil");
    expect(res.body).not.toContain("evil");
    expect(logs.join("\n")).not.toContain("evil");
    // The answer to the creator is the request id and its state, nothing derived or supplied.
    expect(Object.keys(res.json()).sort()).toEqual(["created", "id", "state", "success"]);
  });

  it("the poll route answers exactly { state } and 404s an unknown id", async () => {
    const repo = repoWith(CONFIG("npm test"));
    const rig = await makeRig();
    const { id } = await open(rig, repo);
    const poll = await rig.app.inject({ method: "GET", url: `/api/pipeline-trust/requests/${id}` });
    expect(poll.statusCode).toBe(200);
    expect(poll.json()).toEqual({ state: "pending" });
    const gone = await rig.app.inject({ method: "GET", url: "/api/pipeline-trust/requests/nope" });
    expect(gone.statusCode).toBe(404);
    expect(Object.keys(gone.json())).not.toContain("state");
  });
});

// ── 2.15 / #E2 ───────────────────────────────────────────────────────────────

describe("2.15 / #E2 a worktree's own config is the one requested", () => {
  it("uses the worktree's hash; approval records trust under the main checkout", async () => {
    const repo = repoWith(CONFIG("npm test"));
    const wt = addLinkedWorktree(repo, "os/e2");
    writeConfig(wt, CONFIG("npm run other"));
    known.push(wt);
    const mainHash = trustCore.resolveConfigIn(repo).commandsHash;
    const wtHash = trustCore.resolveConfigIn(wt).commandsHash;
    expect(wtHash).not.toBe(mainHash);

    const rig = await makeRig();
    const { id, hash } = await open(rig, wt);
    expect(hash).toBe(wtHash);
    expect(rig.registry.get(id)?.projectRoot).toBe(wt);
    expect(rig.registry.get(id)?.mainRoot).toBe(repo);

    const approved = await rig.registry.approve(id, phraseOf(hash), "ws");
    expect(approved.ok).toBe(true);
    expect(trustCore.isTrusted(repo, wtHash)).toBe(true);
    expect(trustCore.loadTrust()[trustCore.trustKey(repo, wtHash)]).toBe(true);
    expect(trustCore.isTrusted(repo, mainHash)).toBe(false);
  });
});

// ── 2.16 / #E3 ───────────────────────────────────────────────────────────────

describe("2.16 / #E3 the config root is bounded", () => {
  it("a config above an admitted non-git folder is not read: no_config, nothing pending", async () => {
    const b = plainDir("a", "b");
    writeConfig(path.dirname(b), CONFIG("npm test"));
    known.push(b);
    const rig = await makeRig();
    const res = await create(rig, { cwd: b, trustFile: trustFile() });
    expect(res.statusCode).toBeGreaterThanOrEqual(400);
    expect(res.statusCode).toBeLessThan(500);
    expect(res.json()).toMatchObject({ success: false, code: "no_config" });
    expectNothingCreated(rig);
  });
});

// ── 2.17 / #E4 ───────────────────────────────────────────────────────────────

describe("2.17 / #E4 a subdirectory of a checkout", () => {
  it("resolves the config at the repo root", async () => {
    const repo = repoWith(CONFIG("npm test"));
    const sub = path.join(repo, "packages", "x");
    fs.mkdirSync(sub, { recursive: true });
    const rig = await makeRig();
    const { id } = await open(rig, sub);
    expect(rig.registry.get(id)?.projectRoot).toBe(repo);
  });
});

// ── 2.18 / #E5 ───────────────────────────────────────────────────────────────

describe("2.18 / #E5 creation refusals build nothing and announce nothing", () => {
  it("other_trust_file", async () => {
    const repo = repoWith(CONFIG("npm test"));
    const rig = await makeRig();
    const res = await create(rig, { cwd: repo, trustFile: path.join(tmpDir("pt-other-"), "trust.json") });
    expect(res.statusCode).toBe(403);
    expect(res.json()).toMatchObject({ success: false, code: "other_trust_file" });
    expectNothingCreated(rig);
  });

  it("a missing trustFile is the same refusal (fail closed)", async () => {
    const repo = repoWith(CONFIG("npm test"));
    const rig = await makeRig();
    const res = await create(rig, { cwd: repo });
    expect(res.json()).toMatchObject({ success: false, code: "other_trust_file" });
    expectNothingCreated(rig);
  });

  it("hash_mismatch", async () => {
    const repo = repoWith(CONFIG("npm test"));
    const rig = await makeRig();
    const res = await create(rig, { cwd: repo, trustFile: trustFile(), commandsHash: "f".repeat(64) });
    expect(res.statusCode).toBe(409);
    expect(res.json()).toMatchObject({ success: false, code: "hash_mismatch" });
    expectNothingCreated(rig);
  });

  it("already_trusted", async () => {
    const repo = repoWith(CONFIG("npm test"));
    await trustCore.recordTrust(repo, trustCore.resolveConfigIn(repo).commandsHash);
    const rig = await makeRig();
    const res = await create(rig, { cwd: repo, trustFile: trustFile() });
    expect(res.statusCode).toBe(409);
    expect(res.json()).toMatchObject({ success: false, code: "already_trusted" });
    expectNothingCreated(rig);
  });

  it("no_config", async () => {
    const repo = makeGitRepo({ prefix: "pt-noconfig-" });
    known.push(repo);
    const rig = await makeRig();
    const res = await create(rig, { cwd: repo, trustFile: trustFile() });
    expect(res.statusCode).toBe(404);
    expect(res.json()).toMatchObject({ success: false, code: "no_config" });
    expectNothingCreated(rig);
  });

  it("config_invalid carries the resolver's lines", async () => {
    const repo = repoWith("{ not json");
    const rig = await makeRig();
    const res = await create(rig, { cwd: repo, trustFile: trustFile() });
    expect(res.statusCode).toBe(422);
    const body = res.json() as { success: boolean; code: string; lines: string[] };
    expect(body).toMatchObject({ success: false, code: "config_invalid" });
    expect(body.lines.length).toBeGreaterThan(0);
    expect(body.lines.every((l) => typeof l === "string")).toBe(true);
    expectNothingCreated(rig);
  });

  it("git_unavailable when git times out (fail closed, never projectRoot)", async () => {
    const repo = repoWith(CONFIG("npm test"));
    const rig = await makeRig();
    stubGit("exec sleep 30");
    const started = Date.now();
    const res = await create(rig, { cwd: repo, trustFile: trustFile() });
    expect(Date.now() - started).toBeLessThan(5_500 + 500);
    expect(res.json()).toMatchObject({ success: false, code: "git_unavailable" });
    expectNothingCreated(rig);
  }, 20_000);

  it("a ladder refusal (kill switch) and a rate limit also create nothing; rate_limited carries Retry-After", async () => {
    const repo = repoWith(CONFIG("npm test"));
    const rig = await makeRig();
    state.kill = true;
    const killed = await create(rig, { cwd: repo, trustFile: trustFile() });
    expect(killed.statusCode).toBe(403);
    expect(killed.json()).toMatchObject({ success: false, code: "disabled" });
    expectNothingCreated(rig);
    state.kill = false;
    state.operators = 0;
    const lonely = await create(rig, { cwd: repo, trustFile: trustFile() });
    expect(lonely.json()).toMatchObject({ success: false, code: "no_operator" });
    expectNothingCreated(rig);
  });

  it("rate_limited → 429 with retryAfterMs and a Retry-After header", async () => {
    const repo = repoWith(CONFIG("v0"));
    const rig = await makeRig();
    // Three creates for one projectRoot (each new hash supersedes the last), then the fourth.
    for (let i = 0; i < 3; i++) {
      writeConfig(repo, CONFIG(`v${i}`));
      const ok = await create(rig, { cwd: repo, trustFile: trustFile() });
      expect(ok.statusCode).toBe(200);
    }
    writeConfig(repo, CONFIG("v3"));
    const limited = await create(rig, { cwd: repo, trustFile: trustFile() });
    expect(limited.statusCode).toBe(429);
    const body = limited.json() as { code: string; retryAfterMs: number };
    expect(body.code).toBe("rate_limited");
    expect(body.retryAfterMs).toBeGreaterThan(0);
    expect(Number(limited.headers["retry-after"])).toBeGreaterThan(0);
  });
});

// ── 2.19 / #E6 ───────────────────────────────────────────────────────────────

describe("2.19 / #E6 a symlinked HOME is the same trust file", () => {
  it("accepts a trustFile reached through a symlink", async () => {
    const repo = repoWith(CONFIG("npm test"));
    const link = path.join(tmpDir("pt-link-"), "homelink");
    fs.symlinkSync(home, link);
    const rig = await makeRig();
    const viaLink = path.join(link, ".pi", "openspec-pipeline-trust.json");
    expect(viaLink).not.toBe(trustFile());
    const res = await create(rig, { cwd: repo, trustFile: viaLink });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ success: true, state: "pending" });
  });
});

// ── 2.20 / #E15 ──────────────────────────────────────────────────────────────

describe("2.20 / #E15 no HTTP route settles a request", () => {
  it("registers exactly the five routes; only native-result takes a decision and it cannot approve", async () => {
    const repo = repoWith(CONFIG("npm test"));
    const rig = await makeRig();
    const mine = rig.routes
      .filter((r) => r.url.startsWith("/api/pipeline-trust/") && r.method !== "HEAD")
      .map((r) => `${r.method} ${r.url}`)
      .sort();
    expect(mine).toEqual(
      [
        "GET /api/pipeline-trust/native/pending",
        "GET /api/pipeline-trust/requests/:id",
        "GET /api/pipeline-trust/status",
        "POST /api/pipeline-trust/requests",
        "POST /api/pipeline-trust/requests/:id/native-result",
      ].sort(),
    );
    const { id, hash } = await open(rig, repo);
    for (const verb of ["approve", "deny", "settle", "respond", "decision", "response"]) {
      const res = await rig.app.inject({
        method: "POST",
        url: `/api/pipeline-trust/requests/${id}/${verb}`,
        payload: { phrase: phraseOf(hash), decision: "approve" },
      });
      expect(res.statusCode, verb).toBe(404);
    }
    const viaNative = await local(rig, "POST", `/api/pipeline-trust/requests/${id}/native-result`, { result: "trusted" });
    expect(viaNative.status).toBe(409);
    expect(rig.registry.get(id)?.state).toBe("pending");
    expect(trustCore.isTrusted(repo, hash)).toBe(false);
  });
});

// ── 2.21 / #E20 ──────────────────────────────────────────────────────────────

describe("2.21 / #E20 native routes need a verified local proof from a bare loopback peer", () => {
  it("admits only loopback + verified proof; every other caller is refused with no state change", async () => {
    const repo = repoWith(CONFIG("npm test"));
    const rig = await makeRig();
    const { id } = await open(rig, repo);
    const pending = "/api/pipeline-trust/native/pending";
    const result = `/api/pipeline-trust/requests/${id}/native-result`;

    const ok = await local(rig, "GET", pending);
    expect(ok.status).toBe(200);
    expect((ok.body.requests as Array<{ id: string }>).map((r) => r.id)).toEqual([id]);

    const refused = (r: { status: number; body: Record<string, unknown> }): void => {
      expect(r.status).toBe(403);
      expect(r.body).toMatchObject({ success: false });
      expect(r.body.requests).toBeUndefined();
    };
    // loopback, no proof
    refused(await local(rig, "GET", pending, undefined, { proof: false }));
    refused(await local(rig, "POST", result, { result: "denied" }, { proof: false }));
    // loopback, no proof, login cookie / bearer headers
    refused(await local(rig, "GET", pending, undefined, { proof: false, headers: { cookie: "session=abc" } }));
    refused(await local(rig, "GET", pending, undefined, { proof: false, headers: { authorization: "Bearer device-token" } }));
    // loopback, verified proof, forwarded by a proxy
    refused(await local(rig, "GET", pending, undefined, { headers: { "X-Forwarded-For": "198.51.100.7" } }));
    refused(await local(rig, "POST", result, { result: "denied" }, { headers: { Forwarded: "for=198.51.100.7" } }));
    // a paired device (bearer) and a trusted-network peer: not loopback, no proof
    for (const headers of [{ authorization: "Bearer device-token" }, {}] as const) {
      const res = await rig.app.inject({ method: "GET", url: pending, remoteAddress: "198.51.100.9", headers });
      refused({ status: res.statusCode, body: res.json() });
      const post = await rig.app.inject({ method: "POST", url: result, remoteAddress: "10.0.0.5", headers, payload: { result: "denied" } });
      refused({ status: post.statusCode, body: post.json() });
    }
    expect(rig.registry.get(id)?.state).toBe("pending");
    expect(logs.join("\n")).toContain("reason=local_proof_required");
  });
});

// ── 2.22 / #E21 ──────────────────────────────────────────────────────────────

describe("2.22 / #E21 native-result cannot approve", () => {
  it("'trusted' leaves an untrusted hash pending and the file unchanged; trusted beforehand → approved", async () => {
    const repo = repoWith(CONFIG("npm test"));
    const rig = await makeRig();
    const { id, hash } = await open(rig, repo);
    const url = `/api/pipeline-trust/requests/${id}/native-result`;

    const untrusted = await local(rig, "POST", url, { result: "trusted" });
    expect(untrusted.status).toBe(409);
    expect(untrusted.body).toMatchObject({ success: false, code: "not_trusted" });
    expect(rig.registry.get(id)?.state).toBe("pending");
    expect(fs.existsSync(trustFile())).toBe(false);

    await trustCore.recordTrust(repo, hash); // main's own write (Electron) or the terminal
    const trusted = await local(rig, "POST", url, { result: "trusted" });
    expect(trusted.status).toBe(200);
    expect(trusted.body).toMatchObject({ success: true, state: "approved" });
    expect(rig.registry.get(id)?.state).toBe("approved");
  });

  it("'denied' only ends the request; a bad result or unknown id is refused", async () => {
    const repo = repoWith(CONFIG("npm test"));
    const rig = await makeRig();
    const { id } = await open(rig, repo);
    const url = (i: string) => `/api/pipeline-trust/requests/${i}/native-result`;
    expect((await local(rig, "POST", url(id), { result: "maybe" })).status).toBe(400);
    expect((await local(rig, "POST", url("nope"), { result: "denied" })).status).toBe(404);
    const denied = await local(rig, "POST", url(id), { result: "denied" });
    expect(denied.status).toBe(200);
    expect(rig.registry.get(id)?.state).toBe("denied");
    expect(fs.existsSync(trustFile())).toBe(false);
    expect((await local(rig, "POST", url(id), { result: "denied" })).status).toBe(409);
  });
});

// ── 2.23 / #E22 ──────────────────────────────────────────────────────────────

describe("2.23 / #E22 the status surface", () => {
  it("reports the flags per folder and runs no config command", async () => {
    const sentinel = path.join(tmpDir("pt-sentinel-"), "ran");
    const noConfig = makeGitRepo({ prefix: "pt-s-none-" });
    const invalid = repoWith("{ not json");
    const untrusted = repoWith(CONFIG(`touch ${sentinel}`));
    const trusted = repoWith(CONFIG(`touch ${sentinel}`));
    known.push(noConfig);
    await trustCore.recordTrust(trusted, trustCore.resolveConfigIn(trusted).commandsHash);
    const rig = await makeRig();

    const flags = async (cwd: string) => {
      const res = await statusOf(rig, cwd);
      expect(res.statusCode).toBe(200);
      return res.json() as Record<string, unknown>;
    };
    expect(await flags(noConfig)).toMatchObject({ hasConfig: false, valid: false, trusted: false, projectRoot: null, mainRoot: null });
    expect(await flags(invalid)).toMatchObject({ hasConfig: true, valid: false, trusted: false, projectRoot: null, mainRoot: null });
    expect(await flags(untrusted)).toEqual({ hasConfig: true, valid: true, trusted: false, projectRoot: untrusted, mainRoot: untrusted });
    expect(await flags(trusted)).toEqual({ hasConfig: true, valid: true, trusted: true, projectRoot: trusted, mainRoot: trusted });
    expect(fs.existsSync(sentinel)).toBe(false);
    expectNothingCreated(rig);
  });
});

// ── 2.24 / #E23 ──────────────────────────────────────────────────────────────

describe("2.24 / #E23 status admits its cwd", () => {
  it("an unadmitted cwd is refused 403; an indeterminate one is the shared 503; tokens are released", async () => {
    const cap = captureAdmissions();
    try {
      const stranger = tmpDir("pt-stranger-");
      const rig = await makeRig();
      const refused = await statusOf(rig, stranger);
      expect(refused.statusCode).toBe(403);
      expect(refused.json()).toMatchObject({ success: false, code: "cwd_not_admitted" });

      const admitted = repoWith(CONFIG("npm test"));
      expect((await statusOf(rig, admitted)).statusCode).toBe(200);

      const unavailable = await makeRig({ admitOptions: { runner: failingRunner } });
      const indeterminate = await statusOf(unavailable, tmpDir("pt-unknown-"));
      expect(indeterminate.statusCode).toBe(503);
      expect(indeterminate.headers["retry-after"]).toBe("1");
      expect(indeterminate.json()).toEqual(CWD_ADMISSION_UNAVAILABLE_BODY);

      expect(cap.tokens).toHaveLength(1);
      expect(cap.tokens.filter((t) => isAdmissionLive(t))).toEqual([]);
      expect((await statusOf(rig, "")).statusCode).toBe(400);
      expect((await rig.app.inject({ method: "GET", url: "/api/pipeline-trust/status" })).statusCode).toBe(400);
    } finally {
      cap.restore();
    }
  });
});

// ── 2.25 / #X7 ───────────────────────────────────────────────────────────────

describe("2.25 / #X7 an admission fault is a 503 and never leaks the token", () => {
  it("an indeterminate admission → 503 cwd-admission-unavailable, nothing created", async () => {
    const rig = await makeRig({ admitOptions: { runner: failingRunner } });
    const res = await create(rig, { cwd: tmpDir("pt-x7-"), trustFile: trustFile() });
    expect(res.statusCode).toBe(503);
    expect(res.headers["retry-after"]).toBe("1");
    expect(res.json()).toEqual(CWD_ADMISSION_UNAVAILABLE_BODY);
    expectNothingCreated(rig);
  });

  it("an admission that throws → the same 503", async () => {
    const rig = await makeRig({
      admitOptions: {
        realpath: async () => {
          throw new Error("boom");
        },
      },
    });
    const res = await create(rig, { cwd: tmpDir("pt-x7-"), trustFile: trustFile() });
    expect(res.statusCode).toBe(503);
    expect(res.json()).toEqual(CWD_ADMISSION_UNAVAILABLE_BODY);
    expectNothingCreated(rig);
  });

  it("the token is released even when the create itself throws", async () => {
    const repo = repoWith(CONFIG("npm test"));
    const cap = captureAdmissions();
    try {
      const rig = await makeRig({
        registry: {
          create: async () => {
            throw new Error("registry down");
          },
          get: () => undefined,
          status: async () => ({ ok: false, code: "git_unavailable" }),
          nativePending: () => [],
          markNativeResult: () => ({ ok: false, code: "not_found" }),
        },
      });
      const res = await create(rig, { cwd: repo, trustFile: trustFile() });
      expect(res.statusCode).toBe(500);
      expect(cap.tokens).toHaveLength(1);
      expect(isAdmissionLive(cap.tokens[0])).toBe(false);
    } finally {
      cap.restore();
    }
  });
});

// ── 2.26 / #E18 ──────────────────────────────────────────────────────────────

describe("2.26 / #E18 an approval writes the store the CLI reads", () => {
  it("`trust --check` exits 0 in the main checkout and in a same-config worktree afterwards", async () => {
    const repo = repoWith(CONFIG("npm test"));
    const wt = addLinkedWorktree(repo, "os/e18");
    // real-process-exempt: one short-lived `trust --check` CLI call per assertion; nothing is observed through the process table
    const check = (cwd: string): number | null =>
      spawnSync(process.execPath, [CLI, "trust", "--check"], { cwd, env: { ...process.env, HOME: home }, encoding: "utf8" }).status;
    expect(check(repo)).toBe(4);
    expect(check(wt)).toBe(4);

    const rig = await makeRig();
    const { id, hash } = await open(rig, repo);
    expect((await rig.registry.approve(id, phraseOf(hash), "ws")).ok).toBe(true);
    expect(check(repo)).toBe(0);
    expect(check(wt)).toBe(0);
  }, 30_000);
});

// ── 2.27 / #P1 ───────────────────────────────────────────────────────────────

describe("2.27 / #P1 a hung git never blocks the event loop and fails closed within the budget", () => {
  it("5 parallel status calls each answer git_unavailable ≤ 5.5 s while /api/health stays ≤ 100 ms", async () => {
    const repo = repoWith(CONFIG("npm test"));
    const rig = await makeRig();
    stubGit("exec sleep 30");

    const timed = async () => {
      const t0 = performance.now();
      const res = await statusOf(rig, repo);
      return { ms: performance.now() - t0, status: res.statusCode, body: res.json() as { code?: string } };
    };
    const calls = Promise.all(Array.from({ length: 5 }, timed));

    const healthMs: number[] = [];
    let done = false;
    void calls.then(() => {
      done = true;
    });
    while (!done) {
      const t0 = performance.now();
      const h = await rig.app.inject({ method: "GET", url: "/api/health" });
      healthMs.push(performance.now() - t0);
      expect(h.statusCode).toBe(200);
      await new Promise((r) => setTimeout(r, 200));
    }
    const results = await calls;
    for (const r of results) {
      expect(r.body.code).toBe("git_unavailable");
      expect(r.status).toBeGreaterThanOrEqual(400);
      expect(r.ms).toBeLessThanOrEqual(5_500);
    }
    expect(healthMs.length).toBeGreaterThan(5);
    expect(Math.max(...healthMs)).toBeLessThanOrEqual(100);
  }, 30_000);
});
