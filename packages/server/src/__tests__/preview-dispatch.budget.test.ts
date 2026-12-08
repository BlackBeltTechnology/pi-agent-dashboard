/**
 * Budget lane (`*.budget.test.*`: excluded from blocking runs, collected by the nightly `budget` job; no env
 * gate of its own). P1: the dispatch decision is cheap and does not scan entries (1,024 live entries; relative bound
 * `loaded < base * 1.2 + 5 ms`). The dispatch outcomes are asserted by the blocking `preview-dispatch.test.ts`.
 * The describe's `beforeEach` is copied (module state reassigned per test).
 * Split from `preview-dispatch.test.ts`. See change: serve-live-previews-on-capability-origin (D3; test-plan #P1), migrate-budget-assertions.
 */
import type http from "node:http";
import type { AddressInfo } from "node:net";
import Fastify, { type FastifyInstance } from "fastify";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { LiveCapabilityStore } from "../live-server/live-capability.js";
import { createPreviewDispatch, type PreviewDispatch, previewServerFactory } from "../live-server/preview-dispatch.js";
import { manager, principal, resolved, Upstream } from "./helpers/preview-dispatch-kit.js";

describe("preview dispatch (D3)", () => {
  let upstream: Upstream;
  let store: LiveCapabilityStore;
  let dispatch: PreviewDispatch;
  let app: FastifyInstance;
  let port: number;
  let mintedAt: number;

  beforeEach(async () => {
    upstream = new Upstream();
    await upstream.start();
    store = new LiveCapabilityStore({ now: () => mintedAt });
    mintedAt = 1_000_000;
    dispatch = createPreviewDispatch({
      store,
      manager: manager(() => upstream.port),
      isPeerLocal: () => true,
      shape: { resolved: resolved(), classify: (h) => (h === "myapp.localhost" ? "allowedHosts" : null) },
      enabled: () => true,
      onRefused: () => {},
    });
    app = Fastify({ logger: false, serverFactory: previewServerFactory(() => dispatch) as never });
    app.get("/api/health", async () => ({ dashboard: true }));
    await dispatch.ready();
    await app.listen({ port: 0, host: "127.0.0.1" });
    port = (app.server.address() as AddressInfo).port;
    store.mint("vite-5173", principal, {
      preview: {
        tier: 1,
        ancestors: ["http://localhost:8000"],
        buildOrigin: (l) => ({ origin: `http://${l}.localhost:8000`, originHost: `${l}.localhost:8000` }),
      },
    });
  });

  afterEach(async () => {
    await app.close();
    await dispatch.close();
    await upstream.stop();
  });

  it("P1: the dispatch decision is cheap and does not scan entries (1,024 live entries)", async () => {
    const reqOf = (host: string) => ({ headers: { host }, socket: {} }) as unknown as http.IncomingMessage;
    const time = (n: number) => {
      const t0 = process.hrtime.bigint();
      for (let i = 0; i < n; i++) dispatch.isPreviewRequest(reqOf(`localhost:${port}`));
      return Number(process.hrtime.bigint() - t0);
    };
    time(2000);
    const base = time(20_000);
    for (let i = 0; i < 1024; i++) {
      store.mint(`t-${i}`, { kind: "session", tier: "control", sessionKey: `s-${i}` }, {
        preview: {
          tier: 1,
          ancestors: ["http://localhost:8000"],
          buildOrigin: (l) => ({ origin: `http://${l}.localhost:8000`, originHost: `${l}.localhost:8000` }),
        },
      });
    }
    const loaded = time(20_000);
    expect(loaded).toBeLessThan(base * 1.2 + 5_000_000);
  });
});
