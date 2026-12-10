/**
 * Catalogue invalidation on last-bridge disconnect — full-server proof
 * (D5, test-plan E18 + X14).
 *
 * The catalogue cache used to be ASSIGNED only: `latest === null` meant "no
 * push since server start", so after the first disconnect the availability
 * signal lied forever. The held catalogue is now invalidated when the LAST
 * bridge disconnects — and ONLY then: one session remaining keeps it.
 *
 * X14 pins the consequence: with an api-key credential stored for
 * `openrouter`, the api-key row disappears while the catalogue is unavailable
 * (the stored credential is untouched, only unmanageable from the dashboard)
 * and returns once a catalogue is pushed again.
 *
 * NOTE: `openrouter` is now one of the runtime's OAuth providers, so its stored
 * api key surfaces under the `<id>-api` twin id and the bare `openrouter` id
 * carries the (unauthenticated) OAuth row. The ROW that comes and goes with the
 * catalogue is therefore `openrouter-api`.
 * See changes: redesign-providers-settings-page (D5),
 * delegate-provider-oauth-to-pi-ai (D5 — the id set grew 3 → 7).
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { WebSocket } from "ws";
import { readAuthJson } from "../auth/provider-auth-storage.js";
import { _resetForTests, getLatestCatalogue } from "../package/provider-catalogue-cache.js";
import { createServer, type DashboardServer } from "../server.js";
import { proofFetch } from "../test-support/local-credential-stamp.js";

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function waitFor(check: () => boolean | Promise<boolean>, timeoutMs = 3_000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (await check()) return;
    await wait(25);
  }
  throw new Error("waitFor: condition never became true");
}

async function connectSession(piPort: number, sessionId: string): Promise<WebSocket> {
  const ws = new WebSocket(`ws://127.0.0.1:${piPort}`);
  await new Promise<void>((resolve) => {
    ws.on("open", () => {
      ws.send(JSON.stringify({
        type: "session_register",
        sessionId,
        cwd: "/tmp",
        source: "cli",
      }));
      ws.send(JSON.stringify({ type: "replay_complete", sessionId }));
      setTimeout(resolve, 60);
    });
  });
  return ws;
}

const OPENROUTER_CATALOGUE = [
  {
    id: "openrouter",
    displayName: "OpenRouter",
    hasOAuth: false,
    configured: true,
    source: "stored" as const,
    envVar: "OPENROUTER_API_KEY",
  },
];

async function getJson(port: number, urlPath: string): Promise<{ status: number; body: any }> {
  const res = await proofFetch(`http://127.0.0.1:${port}${urlPath}`);
  return { status: res.status, body: await res.json() };
}

describe("catalogue availability across bridge disconnects", () => {
  let server: DashboardServer;
  let piPort: number;
  let browserPort: number;
  const authDir = path.join(os.homedir(), ".pi", "agent");
  const authPath = path.join(authDir, "auth.json");
  let originalAuth: string | null = null;

  beforeEach(async () => {
    _resetForTests();
    fs.mkdirSync(authDir, { recursive: true });
    try { originalAuth = fs.readFileSync(authPath, "utf-8"); } catch { originalAuth = null; }
    // X14 pre-state: an api-key credential is STORED for openrouter.
    fs.writeFileSync(
      authPath,
      JSON.stringify({ openrouter: { type: "api_key", key: "sk-or-123" } }, null, 2) + "\n",
    );
    server = await createServer({
      port: 0,
      piPort: 0,
      host: "127.0.0.1",
      dev: true,
      autoShutdown: false,
      shutdownIdleSeconds: 999,
      tunnel: false,
    });
    await server.start();
    browserPort = server.httpPort()!;
    piPort = server.piPort()!;
  });

  afterEach(async () => {
    await server.stop();
    _resetForTests();
    if (originalAuth !== null) fs.writeFileSync(authPath, originalAuth);
    else fs.rmSync(authPath, { force: true });
  });

  it("E18: no push → false; push → true; last bridge disconnects → false", async () => {
    const first = await getJson(browserPort, "/api/provider-auth/catalogue-ready");
    expect(first.body).toMatchObject({ ready: false });

    const piWs = await connectSession(piPort, "p1");
    piWs.send(JSON.stringify({
      type: "providers_list",
      sessionId: "p1",
      providers: OPENROUTER_CATALOGUE,
    }));
    await waitFor(() => getLatestCatalogue().length > 0);
    const pushed = await getJson(browserPort, "/api/provider-auth/catalogue-ready");
    expect(pushed.body).toEqual({ ready: true, fallback: false });

    piWs.close();
    await waitFor(async () =>
      (await getJson(browserPort, "/api/provider-auth/catalogue-ready")).body.ready === false);
    const afterClose = await getJson(browserPort, "/api/provider-auth/catalogue-ready");
    expect(afterClose.body).toMatchObject({ ready: false });
  });

  it("one bridge remaining keeps the catalogue ready; only the LAST disconnect invalidates", async () => {
    const ws1 = await connectSession(piPort, "p1");
    const ws2 = await connectSession(piPort, "p2");
    // Catalogues are held per connection (package-registered-provider-loading D6):
    // the remaining bridge keeps the signal ready through its own push.
    ws1.send(JSON.stringify({ type: "providers_list", sessionId: "p1", providers: OPENROUTER_CATALOGUE }));
    ws2.send(JSON.stringify({ type: "providers_list", sessionId: "p2", providers: OPENROUTER_CATALOGUE }));
    await waitFor(() => getLatestCatalogue().length > 0);
    await wait(50);

    ws1.close();
    await wait(150);
    const stillOne = await getJson(browserPort, "/api/provider-auth/catalogue-ready");
    expect(stillOne.body).toEqual({ ready: true, fallback: false });

    ws2.close();
    await waitFor(async () =>
      (await getJson(browserPort, "/api/provider-auth/catalogue-ready")).body.ready === false);
  });

  it("X7 (was X14): the openrouter api-key row is served by the runtime fallback while no bridge is connected, and by the bridge again on the next push", async () => {
    const piWs = await connectSession(piPort, "p1");
    piWs.send(JSON.stringify({ type: "providers_list", sessionId: "p1", providers: OPENROUTER_CATALOGUE }));
    await waitFor(() => getLatestCatalogue().length > 0);

    const before = await getJson(browserPort, "/api/provider-auth/status");
    const rowBefore = before.body.find((r: { id: string }) => r.id === "openrouter-api");
    expect(rowBefore).toBeDefined();
    expect(rowBefore.flowType).toBe("api_key");
    expect(rowBefore.configured).toBe(true);
    // The bare id is the OAuth row now, and it is NOT the one the catalogue
    // drives: it survives the disconnect.
    expect(before.body.find((r: { id: string }) => r.id === "openrouter").flowType)
      .not.toBe("api_key");

    piWs.close();
    await waitFor(async () =>
      (await getJson(browserPort, "/api/provider-auth/catalogue-ready")).body.ready === false);

    // While unavailable the runtime fallback emits the row, backed by the
    // stored credential (it is untouched on disk). See change:
    // fix-provider-catalogue-first-run (test-plan #X7, rewrite of X14).
    const during = await getJson(browserPort, "/api/provider-auth/status");
    const duringRow = during.body.find((r: { id: string }) => r.id === "openrouter-api");
    expect(duringRow).toBeDefined();
    expect(duringRow.source).toBe("stored");
    expect(readAuthJson().openrouter).toEqual({ type: "api_key", key: "sk-or-123" });
    // The response is still a bare array with no envelope (5.4).
    expect(Array.isArray(during.body)).toBe(true);

    // A session pushes a catalogue again → the row returns.
    const ws2 = await connectSession(piPort, "p2");
    ws2.send(JSON.stringify({ type: "providers_list", sessionId: "p2", providers: OPENROUTER_CATALOGUE }));
    await waitFor(async () => {
      const s = await getJson(browserPort, "/api/provider-auth/status");
      return s.body.some((r: { id: string }) => r.id === "openrouter-api");
    });
    const after = await getJson(browserPort, "/api/provider-auth/status");
    expect(after.body.find((r: { id: string }) => r.id === "openrouter-api").configured).toBe(true);
  });
});
