/**
 * Self-check of `qa/tests/20-tunnel-readiness-perf.sh` against stub servers:
 * a server whose `/api/tunnel-readiness` route is absent answers 404 JSON
 * `not_found`, and the script must name that as "server predates the readiness
 * endpoint" without the retired "200 text/html" explanation.
 * The success path (shape gate + latency budget, measured inside the spawned script) is in
 * `qa-tunnel-readiness-script.budget.test.ts`.
 * See change: retro-ux-credential-vault (test-plan X10, design D7, task 2.6).
 */

import type http from "node:http";
import { afterEach, describe, expect, it } from "vitest";
import { JSON_HEADERS, run, startStub } from "./helpers/qa-tunnel-readiness-kit.js";

const servers: http.Server[] = [];
afterEach(async () => {
  await Promise.all(servers.splice(0).map((s) => new Promise<void>((resolve) => s.close(() => resolve()))));
});

const stub = (onReadiness: (res: http.ServerResponse) => void) => startStub(servers, onReadiness);

describe.skipIf(process.platform === "win32")("qa 20-tunnel-readiness-perf.sh", () => {
  it("X10: a missing endpoint (404 JSON not_found) exits 1 naming an older server, with no `200 text/html` wording", async () => {
    const port = await stub((res) => res.writeHead(404, JSON_HEADERS).end('{"success":false,"error":"not_found","message":"No API route for GET /api/tunnel-readiness"}'));
    const { code, out } = await run(port);
    expect(code).toBe(1);
    expect(out).toContain("server predates the readiness endpoint");
    expect(out).not.toMatch(/200 text\/html/);
  });

  it("an older server that answers the missing route with the SPA shell still fails, without the retired wording", async () => {
    const port = await stub((res) => res.writeHead(200, { "content-type": "text/html" }).end("<html></html>"));
    const { code, out } = await run(port);
    expect(code).toBe(1);
    expect(out).toContain("server predates the readiness endpoint");
    expect(out).not.toMatch(/200 text\/html/);
  });

});
