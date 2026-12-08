/**
 * Budget lane (`*.budget.test.*`: excluded from blocking runs by `BUDGET_TEST_EXCLUDE`, collected when the
 * nightly `budget` job sets RUN_BUDGET_TESTS=1; no env gate of its own).
 *
 * P1 — builder latency: 1000 sequential operate-required refusals stay <= 1000 ms (with all three login sources, and
 * with the real knock-gate thunk). Moved from `operate-required.test.ts`; the refusal outcomes are covered by the
 * blocking E1/E4/E5 cases.
 * See change: migrate-budget-assertions.
 */
import type { FastifyReply, FastifyRequest } from "fastify";
import { describe, expect, it } from "vitest";
import { createLocalTrustContext } from "../auth/local-proof.js";
import { sendOperateRequired } from "../auth/operate-required.js";
import { createRequestAccessAvailable } from "../pairing/knock-admission.js";

type ReqSpec = { ip?: string; headers?: Record<string, string>; authVia?: string; principalTier?: string };
const req = (s: ReqSpec = {}) => ({ ip: s.ip ?? "192.168.16.220", headers: s.headers ?? {}, authVia: s.authVia, principalTier: s.principalTier }) as unknown as FastifyRequest;

function stubReply() {
  const out: { status?: number; body?: unknown } = {};
  const reply = {
    code(n: number) { out.status = n; return reply; },
    send(b: unknown) { out.body = b; return Promise.resolve(reply); },
  } as unknown as FastifyReply;
  return { reply, out };
}

describe("P1 builder latency", () => {
  it("1000 sequential refusals with all three login sources composed stay ≤ 1000 ms", async () => {
    const { buildLoginAvailable } = await import("../auth/auth-plugin.js");
    const loginAvailable = buildLoginAvailable(() => false, { isEnabled: () => false }, { enforced: () => true, loginConfigs: () => [{}] });
    const r = req({ authVia: "device", principalTier: "control" });
    const start = performance.now();
    for (let i = 0; i < 1000; i++) {
      const { reply } = stubReply();
      await sendOperateRequired(r, reply, { route: "vault", loginAvailable });
    }
    expect(performance.now() - start).toBeLessThanOrEqual(1000);
  });
});

describe("P1 builder latency with the knock-gate thunk", () => {
  it("1000 on-link refusals with the real thunk and all three login sources stay ≤ 1000 ms", async () => {
    const { buildLoginAvailable } = await import("../auth/auth-plugin.js");
    const loginAvailable = buildLoginAvailable(() => false, { isEnabled: () => false }, { enforced: () => true, loginConfigs: () => [{}] });
    const requestAccessAvailable = createRequestAccessAvailable(
      { hostAdmission: () => ({}), getLanInterfaces: () => [{ address: "192.168.16.1", netmask: "255.255.255.0" }] },
      createLocalTrustContext("t", () => false),
    );
    const r = { ip: "192.168.16.40", socket: { remoteAddress: "192.168.16.40" }, headers: { host: "192.168.16.1:8000" } } as unknown as FastifyRequest;
    const start = performance.now();
    for (let i = 0; i < 1000; i++) {
      const { reply } = stubReply();
      await sendOperateRequired(r, reply, { route: "vault", loginAvailable, requestAccessAvailable });
    }
    expect(performance.now() - start).toBeLessThanOrEqual(1000);
  });
});
