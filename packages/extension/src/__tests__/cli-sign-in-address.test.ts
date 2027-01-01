import http from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it } from "vitest";
import { askLoopback, checkPastedAddress } from "../cli-sign-in/address.js";

// See change: add-mid-turn-tool-oauth (D3).
const servers: http.Server[] = [];
afterEach(async () => {
  await Promise.all(servers.splice(0).map((s) => new Promise((r) => s.close(r))));
});

async function listener(host: string, location?: string): Promise<{ port: number; requests: string[] }> {
  const requests: string[] = [];
  const server = http.createServer((req, res) => {
    requests.push(`${req.method} ${req.url}`);
    res.writeHead(location ? 307 : 200, location ? { Location: location } : {}).end();
  });
  servers.push(server);
  await new Promise<void>((r) => server.listen(0, host, r));
  return { port: (server.address() as AddressInfo).port, requests };
}
const linkFor = (port: number): string =>
  `https://dash.cloudflare.com/oauth2/auth?redirect_uri=${encodeURIComponent(`http://localhost:${port}/oauth/callback`)}&state=right`;

describe("checkPastedAddress and the one request it allows", () => {
  it("sends exactly the right address on, once, for the three spellings of this computer (#E6)", async () => {
    const tool = await listener("127.0.0.1");
    const at = (rest: string): string => `http://localhost:${tool.port}${rest}`;
    const query = "?code=c&state=right";
    const good = ["localhost", "127.0.0.1", "[::1]"].map((h) => `http://${h}:${tool.port}/oauth/callback${query}`);
    const bad = [
      `https://localhost:${tool.port}/oauth/callback${query}`,
      `http://192.168.1.10:${tool.port}/oauth/callback${query}`,
      `http://localhost.evil.test:${tool.port}/oauth/callback${query}`,
      `http://user@localhost:${tool.port}/oauth/callback${query}`,
      `http://localhost@evil.test:${tool.port}/oauth/callback${query}`,
      `http://localhost:${tool.port + 1}/oauth/callback${query}`,
      `http://localhost/oauth/callback${query}`,
      at(`/other${query}`),
      at(`/oauth/callback/..${query}`),
      at(`/oauth%2Fcallback${query}`),
      at("/oauth/callback?code=c&state=wrong"),
      at("/oauth/callback?code=c"),
      at("/oauth/callback?code=c&state=right&state=right"),
      `http://0x7f.1:${tool.port}/oauth/callback${query}`,
      `http://2130706433:${tool.port}/oauth/callback${query}`,
      `http:\\\\localhost:${tool.port}/oauth/callback${query}`,
      at(`/oauth/callback${query}`).replace("local", "lo\tcal"),
      "4/0SECRET-CODE",
      "",
    ];
    for (const text of bad) expect(checkPastedAddress(text, linkFor(tool.port)), text).toBeNull();
    expect(tool.requests).toEqual([]);

    for (const text of good) {
      const target = checkPastedAddress(` ${text}\n`, linkFor(tool.port));
      expect(target, text).toEqual({ port: tool.port, path: `/oauth/callback${query}` });
      await askLoopback(target as NonNullable<typeof target>);
    }
    expect(tool.requests).toEqual(Array(3).fill(`GET /oauth/callback${query}`));
  });

  it("accepts nothing when the shown link does not lead back to this computer", () => {
    const link = "https://accounts.google.com/o?redirect_uri=https%3A%2F%2Fsdk.cloud.google.com%2F&state=right";
    expect(checkPastedAddress("http://localhost/?code=c&state=right", link)).toBeNull();
  });

  it("does not follow a redirect, and reaches a listener on ::1 only (#E7)", async () => {
    const elsewhere = await listener("127.0.0.1");
    let tool = await listener("::1", `http://127.0.0.1:${elsewhere.port}/next`);
    // The two address families share no port numbers by rule; the same one would reach the wrong listener.
    while (tool.port === elsewhere.port) tool = await listener("::1", `http://127.0.0.1:${elsewhere.port}/next`);
    const answer = await askLoopback({ port: tool.port, path: "/oauth/callback?state=right" });
    expect(answer).toEqual({ status: 307, location: `http://127.0.0.1:${elsewhere.port}/next` });
    expect(tool.requests).toEqual(["GET /oauth/callback?state=right"]);
    expect(elsewhere.requests).toEqual([]);
  });
});
