/**
 * One dashboard request from INSIDE the harness container, with local proof.
 *
 * Under the shipped `requireLocalProof: true` default a loopback address alone is not enough: a local-only or
 * operator route answers a bare in-container `curl` with `403 local_proof_required`. A genuine local caller proves it
 * can read this HOME's local token (`X-Pi-Local-Proof`, one proof per method + target), which is what
 * `pi-dashboard api` sends. That CLI hides the HTTP status, so this mints the same header with the app's own minter
 * and keeps the status for the caller to assert.
 */
import { execFileSync } from "node:child_process";
import { httpProofHeaders } from "../../../packages/shared/src/local-credential-proof.js";
import { DASHBOARD_PORT } from "../lifecycle.js";
import { operatorHeaders } from "./bridge-credential.js";
import { resolveContainer } from "./container-proc.js";

export interface LocalResponse {
  status: number;
  body: string;
}

/** `path` is the request target (`/api/…?query`, already encoded); `body` is sent as JSON. */
export function localRequest(method: string, path: string, body?: unknown): LocalResponse {
  const url = `http://127.0.0.1:${DASHBOARD_PORT}${path}`;
  const token = operatorHeaders()["x-pi-local-token"];
  if (!token) throw new Error("the harness local token is not readable: cannot mint local proof");
  const headers = Object.entries(httpProofHeaders(token, url, method)).map(([k, v]) => `${k}: ${v}`);
  if (body !== undefined) headers.push("content-type: application/json");
  const args = ["exec", "-i", resolveContainer(), "curl", "-s", "-w", "\n%{http_code}", "-X", method];
  for (const h of headers) args.push("-H", h);
  if (body !== undefined) args.push("--data-binary", "@-");
  const out = execFileSync("docker", [...args, url], {
    encoding: "utf8",
    input: body === undefined ? "" : JSON.stringify(body),
    maxBuffer: 8 * 1024 * 1024,
    timeout: 150_000,
  });
  const cut = out.lastIndexOf("\n");
  return { status: Number(out.slice(cut + 1)), body: out.slice(0, cut) };
}
