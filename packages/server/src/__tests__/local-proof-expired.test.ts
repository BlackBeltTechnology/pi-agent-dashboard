/**
 * `/api/health` tells a refused local browser whether its proof EXPIRED (vs never existed), and the
 * field admits nothing; waiting never turns bare loopback into trust.
 *
 * Real listener (peer address + headers are the thing under test).
 * See change: redesign-settings-ux-and-onboarding
 * (test-plan #AE82, #AE83, #AX15, #AX16).
 */
import fs from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createLocalTrustContext, LOCAL_PROOF_COOKIE, LOCAL_PROOF_MAX_AGE_S, signLocalProof } from "../auth/local-proof.js";
import { readLocalTokenIfPresent } from "../auth/local-token.js";
import { resetConfigSnapshot } from "../config-snapshot.js";
import { proofFetch } from "../test-support/local-credential-stamp.js";
import { createTestServer, type TestServerHandle } from "../test-support/test-server.js";

let handle: TestServerHandle | undefined;
let dash: string;
const base = () => `http://127.0.0.1:${handle!.httpPort}`;
const HOUR = 3_600_000;

beforeEach(() => {
  dash = path.join(process.env.HOME!, ".pi", "dashboard");
  fs.mkdirSync(dash, { recursive: true });
  fs.writeFileSync(path.join(dash, "config.json"), JSON.stringify({}), { mode: 0o600 });
  resetConfigSnapshot();
});
afterEach(async () => {
  if (handle) await handle.stop();
  handle = undefined;
  fs.rmSync(path.join(dash, "config.json"), { force: true });
  resetConfigSnapshot();
});

/** A cookie correctly signed for the running server whose last use was `idleMs` ago (issued then too). */
function cookieIdle(idleMs: number): string {
  const ctx = createLocalTrustContext(readLocalTokenIfPresent()!, () => true, () => handle!.httpPort);
  return `${LOCAL_PROOF_COOKIE}=${signLocalProof(ctx, Date.now() - idleMs)}`;
}
const health = async (init: RequestInit = {}) => {
  const res = await fetch(`${base()}/api/health`, init);
  expect(res.status).toBe(200);
  return ((await res.json()) as { localProof?: string }).localProof;
};
const refusedBody = async (res: Response) => {
  expect(res.status).toBe(403);
  const body = (await res.json()) as { reason?: string };
  expect(body.reason).toBe("local_proof_required");
  return body;
};

describe("AE82 / AE83 — health reports an idle-expired proof cookie as expired", () => {
  it("AE82: required / expired / absent for every caller kind", async () => {
    handle = await createTestServer();
    expect(await health()).toBe("required");
    expect(await health({ headers: { cookie: cookieIdle(12 * HOUR + 1000) } })).toBe("expired");
    expect(await health({ headers: { cookie: cookieIdle(0) } })).toBeUndefined();
    expect(await health({ headers: { "x-forwarded-for": "203.0.113.9", cookie: cookieIdle(13 * HOUR) } })).toBeUndefined();
    // a forged / foreign-key cookie is not "expired": it is just no proof
    const foreign = createLocalTrustContext("some-other-token", () => true, () => handle!.httpPort);
    const forged = `${LOCAL_PROOF_COOKIE}=${signLocalProof(foreign, Date.now() - 13 * HOUR)}`;
    expect(await health({ headers: { cookie: forged } })).toBe("required");
    // opt-out: field absent
    fs.writeFileSync(path.join(dash, "config.json"), JSON.stringify({ requireLocalProof: false }), { mode: 0o600 });
    resetConfigSnapshot();
    expect(await health({ headers: { cookie: cookieIdle(13 * HOUR) } })).toBeUndefined();
  }, 40000);

  it("AE83: 11h59m59s idle is valid and admitted; 12h00m01s is expired and refused; past the absolute cap is required", async () => {
    handle = await createTestServer();
    const valid = cookieIdle(12 * HOUR - 1000);
    expect(await health({ headers: { cookie: valid } })).toBeUndefined();
    expect((await fetch(`${base()}/api/config`, { headers: { cookie: valid } })).status).toBe(200);

    const expired = cookieIdle(12 * HOUR + 1000);
    expect(await health({ headers: { cookie: expired } })).toBe("expired");
    await refusedBody(await fetch(`${base()}/api/config`, { headers: { cookie: expired } }));

    // browser drops the cookie at the absolute cap; a straggler presented past it reads as `required`
    const pastCap = cookieIdle(LOCAL_PROOF_MAX_AGE_S * 1000 + HOUR);
    expect(await health({ headers: { cookie: pastCap } })).toBe("required");
  }, 40000);
});

describe("AX15 / AX16 — expired admits nothing; waiting never trusts loopback", () => {
  it("AX15: expired cookie is refused on control and operate routes with the same body as no cookie", async () => {
    handle = await createTestServer();
    const expired = { cookie: cookieIdle(13 * HOUR) };
    const control = await refusedBody(await fetch(`${base()}/api/config`, { headers: expired }));
    const controlBare = await refusedBody(await fetch(`${base()}/api/config`));
    expect(control).toEqual(controlBare);
    const post = (headers: Record<string, string>) => fetch(`${base()}/api/restart`, { method: "POST", headers });
    const operate = await refusedBody(await post(expired));
    expect(operate).toEqual(await refusedBody(await post({})));
    // sanity: proof still works, so the refusals above are about the cookie
    expect((await proofFetch(`${base()}/api/config`)).status).toBe(200);
  }, 40000);

  it("AX16: 600 bare-loopback health polls all say required, then a control route is still refused", async () => {
    handle = await createTestServer();
    for (let i = 0; i < 600; i++) expect(await health()).toBe("required");
    await refusedBody(await fetch(`${base()}/api/config`));
  }, 60000);
});
