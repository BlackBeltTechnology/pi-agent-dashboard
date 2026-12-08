/**
 * Budget lane (`*.budget.test.*`: excluded from blocking runs, collected by the nightly `budget` job; no env
 * gate of its own). a server that has the endpoint passes the shape gate and the latency budget: the bound (`BUDGET_MS=2000`, p95
 * gate) is measured INSIDE the spawned `qa/tests/20-tunnel-readiness-perf.sh` and returned as text, so the whole
 * case moves (the script has no env knob to disable its budget). Spawns `bash` via `execFile` (outside the
 * real-process spawn predicate). Spec tunnel-provider: tick p95 < 2 s.
 * Split from `qa-tunnel-readiness-script.test.ts`. See change: retro-ux-credential-vault (test-plan X10), migrate-budget-assertions.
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
  it("a server that has the endpoint passes the shape gate and the latency budget", async () => {
    const port = await stub((res) => res.writeHead(200, JSON_HEADERS).end('{"success":true,"data":{"providers":[]}}'));
    const { code, out } = await run(port);
    expect(out).toContain("PASS: readiness tick within budget");
    expect(code).toBe(0);
  });
});
