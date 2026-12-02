/**
 * Fixtures for the static branch of the live-server proxy tests: a fake prefs store, temp-dir helpers and
 * `makeStatic()` (manager + capability store + Fastify app + staticGate recorder). Shared by
 * `live-static-proxy.test.ts` and its budget sibling.
 * See change: improve-canvas-html-and-url-ux; migrate-budget-assertions.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import Fastify, { type FastifyInstance } from "fastify";
import { createNetworkGuardHook } from "../../auth/localhost-guard.js";
import { createLiveCapabilityHook, LiveCapabilityStore } from "../../live-server/live-capability.js";
import { createLiveServerManager, type LiveServerManager } from "../../live-server/live-server-manager.js";
import { registerLiveServerProxy } from "../../live-server/live-server-proxy.js";

export function fakePrefs() {
  let store: any[] = [];
  return { getLiveServers: () => store, setLiveServers: (t: any[]) => (store = t) } as any;
}

/** A tempdir whose real path is used everywhere (macOS `/var` → `/private/var`). */
export function mkTmp(prefix: string): string {
  return fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), prefix)));
}

export function write(root: string, rel: string, content: string | Buffer = "x") {
  const abs = path.join(root, rel);
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, content);
  return abs;
}

export interface Fixture {
  app: FastifyInstance;
  manager: LiveServerManager;
  store: LiveCapabilityStore;
  root: string;
  cwd: string;
  id: string;
  gate: { allow: (cwd: string, abs: string) => boolean; calls: string[] };
  mint(policy?: { egress?: "open" | "restricted"; scripts?: boolean }): string;
}

export async function makeStatic(opts: { cwd?: string; root?: string } = {}): Promise<Fixture> {
  const cwd = opts.cwd ?? mkTmp("live-static-cwd-");
  const root = opts.root ?? cwd;
  const manager = createLiveServerManager(fakePrefs());
  const reg = manager.startStatic({ cwd, root });
  if (!reg.ok) throw new Error("startStatic failed");
  const id = reg.target.id;
  const store = new LiveCapabilityStore({ isTargetLive: (i) => manager.has(i) });
  const gate = {
    calls: [] as string[],
    allow: (_cwd: string, abs: string) => abs.startsWith(`${cwd}${path.sep}`),
  };
  const app = Fastify({ logger: false });
  app.decorateRequest("isAuthenticated", false);
  app.addHook("onRequest", createLiveCapabilityHook(store));
  app.addHook("onRequest", createNetworkGuardHook({ trustedNetworks: () => [], logDenial: () => {} }));
  registerLiveServerProxy(app, manager, {
    staticGate: async (c, abs) => {
      gate.calls.push(abs);
      return gate.allow(c, abs);
    },
  });
  await app.ready();
  return {
    app,
    manager,
    store,
    root,
    cwd,
    id,
    gate,
    mint: (policy = {}) => {
      const { token } = store.mint(id, { kind: "local" }, { kind: "static", policy });
      return `/live/${id}/~c/${token}`;
    },
  };
}

export const rm = (...dirs: string[]) => {
  for (const d of dirs) fs.rmSync(d, { recursive: true, force: true });
};
