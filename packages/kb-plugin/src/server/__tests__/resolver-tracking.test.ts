// @vitest-environment node
/**
 * The resolver session's lifecycle: running until `agent_settled`, restart re-derivation from persisted status,
 * correlation of the prompt through the token-bound ref, and the folder cleanup on settle (through the real plugin entry).
 * Folded from openspec/changes/redesign-kb-folder-page-and-stale-resolver/test-plan.md: #E10 #E11 #E12 #E13 #E14 #E15 #X4.
 * Exemplars: job-registry.test.ts, reindex-runner.test.ts.
 */
import { mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ServerPluginContext } from "@blackbelt-technology/dashboard-plugin-runtime/server";
import Fastify from "fastify";
import { afterEach, describe, expect, it, vi } from "vitest";

const triage = vi.hoisted(() => ({ run: vi.fn(async (_cwd: string) => ({ stale: 37, withDiff: 36, noBaseline: 1, agentsFiles: 14 })) }));
vi.mock("../triage-runner.js", async (orig) => {
  const real = await orig<typeof import("../triage-runner.js")>();
  return { ...real, defaultTriageRunner: () => ({ run: triage.run, shutdown: async () => {}, liveCount: () => 0 }) };
});

import registerPlugin from "../index.js";
import { cleanup as harnessCleanup, makeFolder } from "./helpers/kb-routes-harness.js";
import { buildStaleApp, type StaleApp } from "./helpers/stale-harness.js";

const roots: string[] = [];
const apps: StaleApp[] = [];
afterEach(async () => {
  for (const a of apps.splice(0)) await a.app.close();
  for (const r of roots.splice(0)) rmSync(r, { recursive: true, force: true });
  for (const r of harnessCleanup.splice(0)) rmSync(r, { recursive: true, force: true });
});
const tmp = (): string => {
  const d = realpathSync(mkdtempSync(join(tmpdir(), "kb-track-")));
  roots.push(d);
  return d;
};
const build = (o: Parameters<typeof buildStaleApp>[0]): StaleApp => {
  const a = buildStaleApp(o);
  apps.push(a);
  return a;
};
const started = async (h: StaleApp, cwd: string): Promise<string> => {
  const res = await h.post(cwd);
  expect(res.statusCode).toBe(200);
  return (res.json() as { reservation: string }).reservation;
};

describe("E10 agent_end alone does not free the folder", () => {
  it("an error agent_end keeps 409; after agent_settled the post answers 200", async () => {
    const cwd = tmp();
    const h = build({ known: [cwd] });
    const reservation = await started(h, cwd);
    h.addResolverSession({ id: "s-res", cwd, status: "idle" }); // the host registered it; the retried attempt sits idle between runs
    h.resolve("s-res", reservation);
    h.emit("s-res", "agent_end");
    const refused = await h.post(cwd);
    expect(refused.statusCode).toBe(409);
    expect(refused.json()).toMatchObject({ running: { sessionId: "s-res" } });
    h.emit("s-res", "agent_settled");
    expect(h.onSettled).toHaveBeenCalledWith(cwd);
    expect((await h.post(cwd)).statusCode).toBe(200);
  });
});

describe("a settled resolver session that streams again does not re-lock the folder (design D5)", () => {
  const statsResolver = async (h: StaleApp, cwd: string): Promise<unknown> => ((await h.getStats(cwd)).json() as { resolver?: unknown }).resolver;

  it("after agent_settled, the user chatting in the same session (persisted streaming) answers 200 and /stats has no resolver", async () => {
    const cwd = tmp();
    const h = build({ known: [cwd] });
    const reservation = await started(h, cwd);
    h.addResolverSession({ id: "s-res", cwd, status: "streaming" });
    h.resolve("s-res", reservation);
    h.emit("s-res", "agent_settled");
    h.sessions[0].status = "streaming"; // the next user message in the finished resolver session
    expect(await statsResolver(h, cwd)).toBeUndefined();
    expect((await h.post(cwd)).statusCode).toBe(200);
  });

  it("after a restart, a streaming resolver locks until its agent_settled; chatting afterwards does not re-lock", async () => {
    const cwd = tmp();
    const h = build({ known: [cwd] });
    h.addResolverSession({ id: "s-old", cwd, status: "streaming" });
    expect((await h.post(cwd)).statusCode).toBe(409);
    h.emit("s-old", "agent_settled");
    h.sessions[0].status = "streaming";
    expect(await statsResolver(h, cwd)).toBeUndefined();
    expect((await h.post(cwd)).statusCode).toBe(200);
  });

  it("a resolver whose prompt was not delivered does not lock the folder when it later streams", async () => {
    const cwd = tmp();
    const h = build({ known: [cwd] });
    h.send.mockReturnValueOnce(false);
    const reservation = await started(h, cwd);
    h.addResolverSession({ id: "s-nodeliver", cwd, status: "idle" });
    h.resolve("s-nodeliver", reservation);
    h.sessions[0].status = "streaming";
    expect((await h.post(cwd)).statusCode).toBe(200);
  });
});

describe("E11-E13 restart: only the persisted status counts", () => {
  it("E11 an idle, connected resolver session does not lock the folder", async () => {
    const cwd = tmp();
    const h = build({ known: [cwd] });
    h.addResolverSession({ id: "s-old", cwd, status: "idle" });
    expect((await h.post(cwd)).statusCode).toBe(200);
  });

  it("E12 a streaming, connected resolver session answers 409 carrying its id", async () => {
    const cwd = tmp();
    const h = build({ known: [cwd] });
    h.addResolverSession({ id: "s-kb", cwd, status: "streaming" });
    const res = await h.post(cwd);
    expect(res.statusCode).toBe(409);
    expect(res.json()).toMatchObject({ running: { sessionId: "s-kb" } });
    expect(h.spawn).not.toHaveBeenCalled();
  });

  it("E13 a streaming resolver session that is not connected does not lock the folder", async () => {
    const cwd = tmp();
    const h = build({ known: [cwd] });
    h.addResolverSession({ id: "s-dead", cwd, status: "streaming", connected: false });
    expect((await h.post(cwd)).statusCode).toBe(200);
  });

  it("a streaming resolver in ANOTHER folder does not lock this one", async () => {
    const cwd = tmp();
    const other = tmp();
    const h = build({ known: [cwd, other] });
    h.addResolverSession({ id: "s-other", cwd: other, status: "streaming" });
    expect((await h.post(cwd)).statusCode).toBe(200);
  });
});

describe("E14 the constant prompt goes to the resolver, once", () => {
  it("onSessionResolved with the reservation sends /skill:dox-resolve-stale --confirmed exactly once", async () => {
    const cwd = tmp();
    const h = build({ known: [cwd] });
    const reservation = await started(h, cwd);
    h.resolve("s-res", reservation);
    h.resolve("s-res", reservation); // a repeated notification does not resend
    expect(h.send.mock.calls).toEqual([["s-res", "/skill:dox-resolve-stale --confirmed"]]);
  });
});

describe("X4 another session in the same folder", () => {
  it("only the session carrying the reservation receives the prompt", async () => {
    const cwd = tmp();
    const h = build({ known: [cwd] });
    const reservation = await started(h, cwd);
    // Another spawn in the folder registers first, under a reservation this plugin never issued: it is ignored.
    h.resolve("s-other", "someone-else");
    h.resolve("s-res", reservation);
    expect(h.send.mock.calls).toEqual([["s-res", "/skill:dox-resolve-stale --confirmed"]]);
    expect(h.lines.some((l) => l.startsWith("warn") && l.includes("s-other"))).toBe(true);
  });
});

describe("E15 a settled resolver frees the folder, drops the summary and reindexes", () => {
  it("through registerPlugin: agent_settled starts a reindex job for the canonical cwd and the next summary recounts", async () => {
    const cwd = realpathSync(makeFolder());
    const app = Fastify();
    const resolved: Array<(id: string, ref: Record<string, unknown>) => void> = [];
    const events: Array<(id: string, ev: unknown) => void> = [];
    const sendToSession = vi.fn(() => true);
    const ctx = {
      fastify: app,
      logger: { info: () => {}, warn: () => {}, error: () => {} },
      consume: (name: string) => {
        if (name === "host.knownFolderCwds") return () => [cwd];
        if (name === "roles.bindings") return { resolve: () => ({ provider: "anthropic", id: "claude-haiku-5-5" }) };
        return undefined;
      },
      provide: () => {},
      sessionManager: { listAll: () => [], listActive: () => [], getSession: () => undefined, isConnected: () => false },
      registerBrowserHandler: () => {},
      onSessionResolved: (h: (typeof resolved)[number]) => (resolved.push(h), () => {}),
      onEvent: (h: (typeof events)[number]) => (events.push(h), () => {}),
      onSessionEnded: () => () => {},
      sendToSession,
      spawnSession: async () => ({ success: true }),
      isPiExtensionInstalled: async () => true,
    } as unknown as ServerPluginContext;
    await registerPlugin(ctx);
    triage.run.mockClear();
    const url = (p: string) => `${p}?cwd=${encodeURIComponent(cwd)}`;
    try {
      expect((await app.inject({ method: "GET", url: url("/api/kb/stale-summary") })).statusCode).toBe(200);
      await app.inject({ method: "GET", url: url("/api/kb/stale-summary") });
      expect(triage.run).toHaveBeenCalledTimes(1); // cached while the drift fingerprint holds
      expect((await app.inject({ method: "GET", url: url("/api/kb/stats") })).json()).toMatchObject({ indexed: false });

      const post = await app.inject({ method: "POST", url: url("/api/kb/resolve-stale") });
      expect(post.statusCode).toBe(200);
      const { reservation } = post.json() as { reservation: string };
      for (const h of resolved) h("s-res", { kbStaleResolver: { reservation } });
      expect(sendToSession).toHaveBeenCalledTimes(1);
      for (const h of events) h("s-res", { eventType: "agent_settled" });

      // A reindex job ran for the folder: the (previously absent) index now holds chunks.
      let stats: { indexed?: boolean; chunks?: number; jobStatus?: string } = {};
      for (let i = 0; i < 400; i++) {
        stats = (await app.inject({ method: "GET", url: url("/api/kb/stats") })).json();
        if (stats.indexed && stats.jobStatus === "idle") break;
        await new Promise((r) => setTimeout(r, 50));
      }
      expect(stats).toMatchObject({ indexed: true, jobStatus: "idle" });
      expect(stats.chunks).toBeGreaterThan(0);

      // The summary cache was dropped: the next summary runs the worker again.
      await app.inject({ method: "GET", url: url("/api/kb/stale-summary") });
      expect(triage.run).toHaveBeenCalledTimes(2);
    } finally {
      await app.close();
    }
  }, 60_000);
});
