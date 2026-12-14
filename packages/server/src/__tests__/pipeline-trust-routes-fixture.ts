/**
 * Shared rig for the `/api/pipeline-trust/*` route tests (`pipeline-trust-routes.test.ts`, blocking lane;
 * `pipeline-trust-routes.budget.test.ts`, nightly budget lane). Real git repos, the real pipeline trust core
 * and the real registry; only the ladder readers are test-controlled. `HOME` points at a temp dir per test.
 * Call `useRigHooks()` once at the top of each test file.
 * See change: dashboard-grant-pipeline-trust (tasks 2.14–2.27).
 */
import { execFileSync } from "node:child_process";
import * as fs from "node:fs";
import type { AddressInfo } from "node:net";
import path from "node:path";
import * as trustCore from "@blackbelt-technology/pi-dashboard-openspec-pipeline/trust-core.js";
import { canonicalBinding, httpPurpose, mintProof } from "@blackbelt-technology/pi-dashboard-shared/local-credential-proof.js";
import Fastify, { type FastifyInstance } from "fastify";
import { afterAll, afterEach, beforeEach, expect } from "vitest";
import { type PipelineTrustChange, type PipelineTrustCore, PipelineTrustRegistry } from "../access/pipeline-trust-registry.js";
import type { HostGateMode } from "../access/prompt-channel.js";
import { createLocalCredentialVerifier } from "../auth/local-credential.js";
import { registerPipelineTrustRoutes } from "../routes/pipeline-trust-routes.js";
import { cleanupAdmissionDirs, makeGitRepo, tmpDir } from "./helpers/admission-test-kit.js";

const TOKEN = "pipeline-trust-route-token-0123456789abcdefghijklmnop";

export let home: string;
let prevHome: string | undefined;
let prevPath: string | undefined;
export let known: string[];
export let state: { kill: boolean; prompt: boolean; mode: HostGateMode; operators: number };
export let events: PipelineTrustChange[];
export let logs: string[];
const apps: FastifyInstance[] = [];

/** Register the per-test home/PATH isolation and the cleanup hooks; call once at the top of a test file. */
export function useRigHooks(): void {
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
}

// ── fixtures ─────────────────────────────────────────────────────────────────

export const CONFIG = (verifyTest: string): Record<string, unknown> => ({
  version: 1,
  git: { baseBranch: "main" },
  isolation: { mode: "branch" },
  verify: { test: verifyTest },
});

export function writeConfig(root: string, config: unknown): void {
  fs.mkdirSync(path.join(root, ".pi"), { recursive: true });
  fs.writeFileSync(path.join(root, ".pi", "openspec-pipeline.json"), typeof config === "string" ? config : JSON.stringify(config, null, 2));
}

function git(cwd: string, ...args: string[]): void {
  execFileSync("git", ["-c", "user.email=t@t.com", "-c", "user.name=T", ...args], { cwd, stdio: ["ignore", "pipe", "pipe"] });
}

/** A real git repo with `config` committed, registered as a known folder. */
export function repoWith(config: unknown): string {
  const repo = makeGitRepo({ prefix: "pt-repo-" });
  writeConfig(repo, config);
  git(repo, "add", "-A");
  git(repo, "commit", "-m", "config");
  known.push(repo);
  return repo;
}

/** A directory that is NOT a git checkout (admitted because it is a known folder). */
export function plainDir(...segs: string[]): string {
  const base = tmpDir("pt-plain-");
  const d = path.join(base, ...segs);
  fs.mkdirSync(d, { recursive: true });
  return d;
}

/** Put a `git` stub first on PATH (`body` is its shell script); the real PATH stays behind it. */
export function stubGit(body: string): void {
  const dir = tmpDir("pt-git-stub-");
  const file = path.join(dir, "git");
  fs.writeFileSync(file, `#!/bin/sh\n${body}\n`);
  fs.chmodSync(file, 0o755);
  process.env.PATH = `${dir}${path.delimiter}${prevPath ?? ""}`;
}

export const trustFile = (): string => trustCore.trustFilePath();
export const phraseOf = (hash: string): string => `trust ${hash.slice(0, 8)}`;

export interface Rig {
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

export async function makeRig(opts: RigOptions = {}): Promise<Rig> {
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

export const create = (rig: Rig, body: unknown) =>
  rig.app.inject({ method: "POST", url: "/api/pipeline-trust/requests", payload: body as object });
export const statusOf = (rig: Rig, cwd: string) =>
  rig.app.inject({ method: "GET", url: `/api/pipeline-trust/status?cwd=${encodeURIComponent(cwd)}` });

/** A request over the real loopback socket, with (default) or without a verified local proof. */
export async function local(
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
export async function open(rig: Rig, cwd: string): Promise<{ id: string; hash: string }> {
  const res = await create(rig, { cwd, trustFile: trustFile() });
  expect(res.statusCode).toBe(200);
  const id = (res.json() as { id: string }).id;
  const view = rig.registry.get(id);
  if (!view) throw new Error("request missing");
  return { id, hash: view.commandsHash };
}

/** No request exists, none was announced (the contract of every creation refusal). */
export function expectNothingCreated(rig: Rig): void {
  expect(rig.registry.stats().pending).toBe(0);
  expect(events).toEqual([]);
}
