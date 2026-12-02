/**
 * Shared fixtures for the duplicate-cookie gate tests (`dup-cookie-perf.test.ts` + its budget sibling):
 * a realistic ~3 KB Cookie jar, a Fastify app with/without the gate, and a keep-alive loopback client.
 * See change: serve-live-previews-on-capability-origin; migrate-budget-assertions.
 */
import http from "node:http";
import type { AddressInfo } from "node:net";
import Fastify, { type FastifyInstance } from "fastify";
import { createDuplicateCookieGate, DuplicateCookieLog } from "../../auth/duplicate-cookie-gate.js";

export const quiet = () => new DuplicateCookieLog(() => {});
export const p95 = (xs: number[]): number => {
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor(s.length * 0.95))];
};
export const median = (xs: number[]): number => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)];

/** 4 distinct dashboard cookies + 30 foreign cookies, ~3 KB: a browser that has seen a lot of sites on this host. */
export function realisticCookie(): string {
  const dash = ["pi_dash_token", "pi_dash_local", "pi_dash_device", "pi_dash_pool_8101"].map((n) => `${n}=${"d".repeat(120)}`);
  const foreign = Array.from({ length: 30 }, (_, i) => `_ga_${i}=${"v".repeat(70)}`);
  // interleave so the dashboard names are not all at the front
  const out: string[] = [];
  for (let i = 0; i < foreign.length; i++) {
    out.push(foreign[i]);
    if (i % 8 === 3) out.push(dash[Math.floor(i / 8)]);
  }
  return out.join("; ");
}

export async function mkApp(withHook: boolean): Promise<FastifyInstance> {
  const app = Fastify({ logger: false });
  if (withHook) app.addHook("onRequest", createDuplicateCookieGate({ tier2: () => false, log: quiet() }));
  app.get("/api/sessions", async () => ({ ok: true }));
  await app.listen({ port: 0, host: "127.0.0.1" });
  return app;
}

/** A keep-alive client over a real loopback socket: the latency a browser actually sees, not an in-process `inject`. */
export function client(app: FastifyInstance) {
  const port = (app.server.address() as AddressInfo).port;
  const agent = new http.Agent({ keepAlive: true, maxSockets: 1 });
  return {
    agent,
    get: (cookie: string) =>
      new Promise<number>((resolve, reject) => {
        const r = http.request({ host: "127.0.0.1", port, path: "/api/sessions", agent, headers: { cookie } }, (res) => {
          res.resume();
          res.on("end", () => resolve(res.statusCode ?? 0));
        });
        r.on("error", reject);
        r.end();
      }),
  };
}
