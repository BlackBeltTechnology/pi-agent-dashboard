/**
 * Shared fixtures of `qa-tunnel-readiness-script.test.ts` and its `qa-tunnel-readiness-script.budget.test.ts`
 * sibling: stub HTTP servers for `/api/health` + `/api/tunnel-readiness` and the `bash` runner of
 * `qa/tests/20-tunnel-readiness-perf.sh`. The budget case spawns `bash` through `execFile` (outside the
 * real-process spawn predicate).
 *
 * See change: migrate-budget-assertions (M-srv-15; design D3).
 */
import { execFile } from "node:child_process";
import http from "node:http";
import type { AddressInfo } from "node:net";
import path from "node:path";
import { fileURLToPath } from "node:url";

const script = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../../../../qa/tests/20-tunnel-readiness-perf.sh");

export const JSON_HEADERS = { "content-type": "application/json; charset=utf-8" };

/** Start a stub server (pushed on `servers` for the caller's `afterEach`) and return its port. */
export async function startStub(servers: http.Server[], onReadiness: (res: http.ServerResponse) => void): Promise<number> {
  const server = http.createServer((req, res) => {
    if (req.url === "/api/health") { res.writeHead(200, JSON_HEADERS).end('{"success":true}'); return; }
    if (req.url === "/api/tunnel-readiness") { onReadiness(res); return; }
    res.writeHead(404, JSON_HEADERS).end('{"success":false,"error":"not_found"}');
  });
  servers.push(server);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  return (server.address() as AddressInfo).port;
}

export function run(port: number): Promise<{ code: number; out: string }> {
  return new Promise((resolve) => {
    execFile("bash", [script], { env: { ...process.env, PI_QA_PORT: String(port), PI_QA_READINESS_SAMPLES: "3" }, timeout: 60_000 }, (err, stdout, stderr) => {
      resolve({ code: err ? ((err as { code?: number }).code ?? 1) : 0, out: `${stdout}${stderr}` });
    });
  });
}
