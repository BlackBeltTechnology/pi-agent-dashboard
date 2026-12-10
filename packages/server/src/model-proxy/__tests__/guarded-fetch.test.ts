/**
 * `guardedFetch`: per-request target vet at send time, no redirect following,
 * last-status and secret recording (test-plan #X1, #X2).
 *
 * Harness glue (egress-vet lookup stub, fake upstream servers) follows
 * `__tests__/provider-probe.test.ts`.
 *
 * See change: add-provider-completion-test (D1).
 */
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setProbeLookupAll } from "../../package/provider-probe.js";
import { createGuardedFetch, GuardedFetchRefusal } from "../guarded-fetch.js";

const servers: Server[] = [];

async function listen(handler: (req: IncomingMessage, res: ServerResponse) => void): Promise<{ url: string; hits: string[] }> {
  const hits: string[] = [];
  const server = createServer((req, res) => {
    hits.push(`${req.method} ${req.url}`);
    handler(req, res);
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  servers.push(server);
  return { url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, hits };
}

beforeEach(() => setProbeLookupAll(async () => [{ address: "93.184.216.34", family: 4 }]));
afterEach(async () => {
  setProbeLookupAll(null);
  await Promise.all(servers.splice(0).map((s) => new Promise<void>((r) => s.close(() => r()))));
});

describe("guardedFetch target vet (X1)", () => {
  it("never connects to a metadata address and records a target refusal", async () => {
    setProbeLookupAll(async () => [{ address: "169.254.169.254", family: 4 }]);
    const baseFetch = vi.fn(async () => new Response("{}"));
    const guarded = createGuardedFetch({ baseFetch: baseFetch as unknown as typeof fetch });

    const err = await guarded.fetch("http://169.254.169.254/v1/chat/completions", { method: "POST" }).catch((e) => e);

    expect(err).toBeInstanceOf(GuardedFetchRefusal);
    expect(baseFetch).not.toHaveBeenCalled();
    expect(guarded.refusal).toEqual({ kind: "target", message: "target refused" });
  });

  it("vets every request URL when it is sent, not once", async () => {
    const vet = vi.fn(async (url: string) => (url.includes("evil") ? { ok: false as const, error: "no" } : { ok: true as const }));
    const baseFetch = vi.fn(async () => new Response("{}", { status: 200 }));
    const guarded = createGuardedFetch({ vet, baseFetch: baseFetch as unknown as typeof fetch });

    await guarded.fetch("https://good.example/v1/a");
    await expect(guarded.fetch("https://evil.example/v1/b")).rejects.toBeInstanceOf(GuardedFetchRefusal);

    expect(vet.mock.calls.map((c) => c[0])).toEqual(["https://good.example/v1/a", "https://evil.example/v1/b"]);
    expect(baseFetch).toHaveBeenCalledTimes(1);
  });

  it("sends redirect: manual", async () => {
    const baseFetch = vi.fn(async (_u: unknown, _i?: RequestInit) => new Response("{}", { status: 200 }));
    const guarded = createGuardedFetch({ baseFetch: baseFetch as unknown as typeof fetch });
    await guarded.fetch("https://h.example/v1", { method: "POST", redirect: "follow" });
    expect(baseFetch.mock.calls[0][1]).toMatchObject({ redirect: "manual", method: "POST" });
  });
});

describe("guardedFetch redirects (X2)", () => {
  it("does not follow a 302: the Location target gets 0 requests; the refusal says redirect", async () => {
    const target = await listen((_req, res) => res.writeHead(200).end("{}"));
    const origin = await listen((_req, res) => res.writeHead(302, { location: `${target.url}/` }).end());
    const guarded = createGuardedFetch();

    const err = await guarded.fetch(`${origin.url}/v1/chat/completions`, { method: "POST", body: "{}" }).catch((e) => e);

    expect(err).toBeInstanceOf(GuardedFetchRefusal);
    expect((err as Error).message).toBe("redirect refused");
    expect(origin.hits).toHaveLength(1);
    expect(target.hits).toEqual([]);
    expect(guarded.refusal).toEqual({ kind: "redirect", message: "redirect refused" });
    expect(guarded.lastStatus).toBe(302);
  });
});

describe("guardedFetch recording", () => {
  it("records the last HTTP status of a response it returns", async () => {
    const upstream = await listen((_req, res) => res.writeHead(429).end("slow down"));
    const guarded = createGuardedFetch();
    expect(guarded.lastStatus).toBeUndefined();
    const res = await guarded.fetch(`${upstream.url}/v1/x`, { method: "POST" });
    expect(res.status).toBe(429);
    expect(guarded.lastStatus).toBe(429);
  });

  it("records header values (also the part after an auth scheme) and query values as secrets, not benign headers", async () => {
    const baseFetch = vi.fn(async () => new Response("{}", { status: 200 }));
    const guarded = createGuardedFetch({ vet: async () => ({ ok: true }), baseFetch: baseFetch as unknown as typeof fetch });

    await guarded.fetch("https://h.example/v1/x?key=q-9&alt=sse", {
      method: "POST",
      headers: {
        Authorization: "Bearer sk-sent-1",
        "X-Team": "s3cret",
        "x-api-key": "ak-777",
        "Content-Type": "application/json",
        "anthropic-version": "2023-06-01",
      },
    });

    const secrets = guarded.secrets();
    for (const s of ["Bearer sk-sent-1", "sk-sent-1", "s3cret", "ak-777", "q-9"]) expect(secrets).toContain(s);
    for (const s of ["application/json", "2023-06-01"]) expect(secrets).not.toContain(s);
  });

  it("accepts a Headers instance and a Request as input", async () => {
    const baseFetch = vi.fn(async () => new Response("{}", { status: 200 }));
    const guarded = createGuardedFetch({ vet: async () => ({ ok: true }), baseFetch: baseFetch as unknown as typeof fetch });

    await guarded.fetch("https://h.example/v1", { headers: new Headers({ "X-Team": "from-headers" }) });
    await guarded.fetch(new Request("https://h.example/v2?token=tok-123", { headers: { "X-Other": "from-request" } }));

    expect(guarded.secrets()).toEqual(expect.arrayContaining(["from-headers", "from-request", "tok-123"]));
  });
});
