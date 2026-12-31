/**
 * Web Push + FCM transports with their network edge mocked.
 * Harness: `changelog-remote.test.ts` (mocked fetch).
 * See change: add-server-push-notifications (test-plan #X16, #X17).
 */
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createPushDispatcher } from "../push/push-dispatcher.js";
import { createPushService } from "../push/push-service.js";
import { createPushTokenRegistry } from "../push/push-token-registry.js";
import { createFcmTransport } from "../push/push-transports/fcm.js";
import type { PushPayload, PushToken } from "../push/push-transports/types.js";
import { createWebPushTransport } from "../push/push-transports/web-push.js";
import { loadOrGenerateVapidKeys } from "../push/push-vapid.js";
import { type TlsReceiver, tlsReceiver } from "./helpers/push-webhook-kit.js";

const payload: PushPayload = {
  type: "session_attention",
  trigger: "input",
  sessionId: "abc",
  title: "p: waiting for input",
  body: "m",
  url: "/session/abc",
};

const SUB = JSON.stringify({
  endpoint: "https://fcm.googleapis.com/fcm/send/SECRETID",
  keys: { p256dh: "p", auth: "a" },
});

const quiet = { info() {}, warn() {}, error() {} };
const flush = () => new Promise((r) => setTimeout(r, 20));

describe("web-push transport (test-plan #X16)", () => {
  let tmpDir: string;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "push-transports-test-"));
  });
  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  function withStatuses(statuses: Array<number>) {
    const calls: Array<{ subscription: unknown; body: string; options: any }> = [];
    const sendNotification = vi.fn(async (subscription: unknown, body: string, options: any) => {
      calls.push({ subscription, body, options });
      const status = statuses.shift()!;
      if (status >= 200 && status < 300) return { statusCode: status, body: "", headers: {} };
      throw Object.assign(new Error(`Received unexpected response code ${status} for ${SUB}`), { statusCode: status });
    });
    const transport = createWebPushTransport({
      vapidKeys: { publicKey: "pub", privateKey: "priv" },
      contactEmail: "me@example.com",
      sendNotification,
      selfPort: () => null,
      lookupAll: async () => [{ address: "142.250.0.1", family: 4 }],
    });
    return { transport, calls };
  }

  it("re-vets the push endpoint at delivery: a metadata address is never contacted", async () => {
    const sendNotification = vi.fn(async () => ({ statusCode: 201, body: "", headers: {} }));
    let answer = "142.250.0.1";
    const transport = createWebPushTransport({
      vapidKeys: { publicKey: "pub", privateKey: "priv" },
      contactEmail: "me@example.com",
      sendNotification,
      selfPort: () => null,
      lookupAll: async () => [{ address: answer, family: 4 }],
    });
    const tok = { id: "x", deviceToken: SUB, transport: "web-push", registeredAt: 0, lastUsedAt: 0 };
    expect((await transport.send(tok, payload)).ok).toBe(true);
    // Pinned: the request carries an https.Agent whose lookup returns the vetted address.
    const agent = (sendNotification.mock.calls[0] as any[])[2].agent;
    expect(agent).toBeDefined();
    const pinned = await new Promise<string>((resolve) =>
      agent.options.lookup("fcm.googleapis.com", {}, (_e: unknown, addr: string) => resolve(addr)),
    );
    expect(pinned).toBe("142.250.0.1");

    answer = "169.254.169.254";
    expect(await transport.send(tok, payload)).toMatchObject({ ok: false });
    expect(sendNotification).toHaveBeenCalledTimes(1);
  });

  it.each([410, 404])("%i → token pruned", async (status) => {
    const t = 0;
    const registry = createPushTokenRegistry({ path: path.join(tmpDir, `t${status}.json`), now: () => t });
    const { transport } = withStatuses([status]);
    const r = registry.add({ deviceToken: SUB, transport: "web-push" });
    const d = createPushDispatcher({
      registry,
      transports: { "web-push": transport },
      coalesceWindowMs: 5_000,
      getSession: (id) => ({ id, cwd: "/p", name: "p" }) as any,
      logger: quiet,
    });
    d.fanout("abc", { eventType: "agent_end", after: { status: "idle" }, unreadEdge: true });
    await flush();
    expect(r.ok && registry.get(r.token.id)).toBeFalsy();
  });

  it("201 → ok and lastUsedAt updated; sends VAPID details and the JSON payload", async () => {
    let t = 1_000;
    const registry = createPushTokenRegistry({ path: path.join(tmpDir, "ok.json"), now: () => t });
    const { transport, calls } = withStatuses([201]);
    const r = registry.add({ deviceToken: SUB, transport: "web-push" });
    if (!r.ok) throw new Error("add");
    const d = createPushDispatcher({
      registry,
      transports: { "web-push": transport },
      coalesceWindowMs: 5_000,
      getSession: (id) => ({ id, cwd: "/p", name: "p" }) as any,
      logger: quiet,
      now: () => t,
    });
    t = 9_000;
    expect(await d.test(r.token.id)).toEqual([{ tokenId: r.token.id, ok: true }]);
    expect(registry.get(r.token.id)?.lastUsedAt).toBe(9_000);
    expect(calls[0].subscription).toEqual(JSON.parse(SUB));
    expect(JSON.parse(calls[0].body)).toMatchObject({ type: "session_attention", url: "/" });
    expect(calls[0].options.vapidDetails).toEqual({ subject: "mailto:me@example.com", publicKey: "pub", privateKey: "priv" });
  });

  it("a 500 is a failure that returns only the status, never the endpoint", async () => {
    const { transport } = withStatuses([500]);
    const res = await transport.send({ id: "x", deviceToken: SUB, transport: "web-push", registeredAt: 0, lastUsedAt: 0 }, payload);
    expect(res).toEqual({ ok: false, status: 500 });
  });
});

// Test-only keys, never used anywhere else. The VAPID pair was generated by web-push 3.6.7.
const STORED_VAPID = {
  publicKey: "BGKs7ZtiupGq6AYZlOyb_2KrFLH5YIB7KLxEy7CNm2acqO5ERWZQ9pYUvdt--iIGBHolvHguJp7j8p9FvDFNB_8",
  privateKey: "gT58vUVuOXbDeUvktBjPhJn_zey2H4f8GgjDyVmuPgY",
};
const SUBSCRIBER = {
  publicKey: "BK9RyNtjrAJtStc9PSB-xiV6wvfZDlesuxO3mCBduVDKUaE--68QHk3PK-RJXVJUioDqle2atTe4ZQXpjedDvdY",
  privateKey: "81UZS2mVp_qqjFjp0YgmJpYGyXnzu5kMBWKxADAQSv8",
  auth: "jG3xq8QJPC35BPdOiz0G1A",
};

const b64 = (s: string) => Buffer.from(s, "base64url");
const hkdf = (salt: Buffer, ikm: Buffer, info: Buffer | string, length: number) =>
  Buffer.from(crypto.hkdfSync("sha256", ikm, salt, info, length));

/** Decrypts an RFC 8291 `aes128gcm` push message as the subscribed browser would. */
function decryptPushMessage(body: Buffer): string {
  // RFC 8188 header: salt (16), record size (4), key id length (1), key id = sender public key.
  const salt = body.subarray(0, 16);
  const senderKey = body.subarray(21, 21 + body[20]);
  const record = body.subarray(21 + body[20]);
  const ecdh = crypto.createECDH("prime256v1");
  ecdh.setPrivateKey(b64(SUBSCRIBER.privateKey));
  const keyInfo = Buffer.concat([Buffer.from("WebPush: info\0"), b64(SUBSCRIBER.publicKey), senderKey]);
  const ikm = hkdf(b64(SUBSCRIBER.auth), ecdh.computeSecret(senderKey), keyInfo, 32);
  const key = hkdf(salt, ikm, "Content-Encoding: aes128gcm\0", 16);
  const nonce = hkdf(salt, ikm, "Content-Encoding: nonce\0", 12);
  const decipher = crypto.createDecipheriv("aes-128-gcm", key, nonce);
  decipher.setAuthTag(record.subarray(-16));
  const plain = Buffer.concat([decipher.update(record.subarray(0, -16)), decipher.final()]);
  return plain.subarray(0, plain.lastIndexOf(2)).toString("utf8"); // 0x02 ends the last record
}

/** Whether `jwt` carries a valid ES256 signature of the raw P-256 `publicKey`. */
function verifiesWith(jwt: string, publicKey: string): boolean {
  const raw = b64(publicKey);
  const key = crypto.createPublicKey({
    format: "jwk",
    key: {
      kty: "EC",
      crv: "P-256",
      x: raw.subarray(1, 33).toString("base64url"),
      y: raw.subarray(33).toString("base64url"),
    },
  });
  const dot = jwt.lastIndexOf(".");
  return crypto.verify(
    "sha256",
    Buffer.from(jwt.slice(0, dot)),
    { key, dsaEncoding: "ieee-p1363" },
    b64(jwt.slice(dot + 1)),
  );
}

// Runs the real library: no injected `sendNotification`.
describe("web-push library against a TLS receiver", () => {
  let tmpDir: string;
  let receiver: TlsReceiver | undefined;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "push-library-test-"));
  });
  afterEach(async () => {
    await receiver?.close();
    receiver = undefined;
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  async function sendTo(status: number) {
    receiver = await tlsReceiver(status);
    const vapidFile = path.join(tmpDir, "push-vapid.json");
    fs.writeFileSync(vapidFile, JSON.stringify(STORED_VAPID));
    const transport = createWebPushTransport({
      vapidKeys: loadOrGenerateVapidKeys(vapidFile),
      contactEmail: "me@example.com",
      selfPort: () => null,
      lookupAll: async () => [{ address: "127.0.0.1", family: 4 }],
    });
    const deviceToken = JSON.stringify({
      endpoint: `https://a.test:${receiver.port}/push/1`,
      keys: { p256dh: SUBSCRIBER.publicKey, auth: SUBSCRIBER.auth },
    });
    const tok: PushToken = { id: "x", deviceToken, transport: "web-push", registeredAt: 0, lastUsedAt: 0 };
    return { result: await transport.send(tok, payload), requests: receiver.requests };
  }

  it("#E7 a key pair stored by version 3 signs, and the stored subscription decrypts the message", async () => {
    const { result, requests } = await sendTo(201);
    expect(result).toEqual({ ok: true });
    expect(requests).toHaveLength(1);
    const [req] = requests;
    expect(req).toMatchObject({ method: "POST", url: "/push/1" });
    expect(req.headers["content-encoding"]).toBe("aes128gcm");
    const [, jwt, sentKey] = /^vapid t=([^,]+), k=(.+)$/.exec(req.headers.authorization ?? "") ?? [];
    expect(sentKey).toBe(STORED_VAPID.publicKey);
    expect(verifiesWith(jwt, STORED_VAPID.publicKey)).toBe(true);
    expect(JSON.parse(decryptPushMessage(req.body))).toEqual(payload);
  });

  it.each([
    [410, { ok: false, gone: true, status: 410 }],
    [404, { ok: false, gone: true, status: 404 }],
    [429, { ok: false, status: 429 }],
  ])("#X1 the library's error for a %i answer maps to the push outcome", async (status, expected) => {
    const { result, requests } = await sendTo(status);
    expect(result).toEqual(expected);
    expect(requests).toHaveLength(1);
  });
});

describe("FCM transport (test-plan #X17)", () => {
  let tmpDir: string;
  let saPath: string;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "push-fcm-test-"));
    const { privateKey, publicKey } = crypto.generateKeyPairSync("rsa", { modulusLength: 2048 });
    saPath = path.join(tmpDir, "sa.json");
    fs.writeFileSync(
      saPath,
      JSON.stringify({
        project_id: "proj-1",
        client_email: "svc@proj-1.iam.gserviceaccount.com",
        private_key: privateKey.export({ type: "pkcs8", format: "pem" }),
        token_uri: "https://oauth2.googleapis.com/token",
      }),
    );
    (globalThis as any).__fcmPublicKey = publicKey;
  });
  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  const fcmToken: PushToken = { id: "f1", deviceToken: "device-token-1", transport: "fcm", registeredAt: 0, lastUsedAt: 0 };

  function mockFetch(sendResponses: Array<{ status: number; body?: unknown }>) {
    const tokenCalls: string[] = [];
    const sendCalls: Array<{ url: string; auth: string; body: any }> = [];
    let n = 0;
    const fetchImpl = vi.fn(async (url: string | URL, init?: RequestInit) => {
      const u = String(url);
      if (u === "https://oauth2.googleapis.com/token") {
        const assertion = new URLSearchParams(String(init?.body)).get("assertion")!;
        tokenCalls.push(assertion);
        n++;
        return new Response(JSON.stringify({ access_token: `at-${n}`, expires_in: 3600 }), { status: 200 });
      }
      const headers = new Headers(init?.headers);
      sendCalls.push({ url: u, auth: headers.get("authorization") ?? "", body: JSON.parse(String(init?.body)) });
      const next = sendResponses.shift()!;
      return new Response(next.body === undefined ? "{}" : JSON.stringify(next.body), { status: next.status });
    });
    return { fetchImpl, tokenCalls, sendCalls };
  }

  it("signs an RS256 JWT, sends with a Bearer token, re-signs and retries once after 401", async () => {
    const m = mockFetch([{ status: 401 }, { status: 200, body: { name: "projects/proj-1/messages/1" } }]);
    const created = createFcmTransport({ serviceAccountPath: saPath, fetchImpl: m.fetchImpl as any });
    expect(created.ok).toBe(true);
    if (!created.ok) return;
    const res = await created.transport.send(fcmToken, payload);
    expect(res.ok).toBe(true);
    expect(m.tokenCalls).toHaveLength(2);
    expect(m.sendCalls).toHaveLength(2);
    expect(m.sendCalls[0].url).toBe("https://fcm.googleapis.com/v1/projects/proj-1/messages:send");
    expect(m.sendCalls[0].auth).toBe("Bearer at-1");
    expect(m.sendCalls[1].auth).toBe("Bearer at-2");
    expect(m.sendCalls[1].body.message.token).toBe("device-token-1");
    expect(m.sendCalls[1].body.message.notification).toEqual({ title: payload.title, body: payload.body });

    // The assertion is a valid RS256 JWT signed with the service-account key.
    const [h, c, sig] = m.tokenCalls[0].split(".");
    expect(JSON.parse(Buffer.from(h, "base64url").toString())).toEqual({ alg: "RS256", typ: "JWT" });
    const claims = JSON.parse(Buffer.from(c, "base64url").toString());
    expect(claims).toMatchObject({
      iss: "svc@proj-1.iam.gserviceaccount.com",
      scope: "https://www.googleapis.com/auth/firebase.messaging",
      aud: "https://oauth2.googleapis.com/token",
    });
    const ok = crypto.verify("RSA-SHA256", Buffer.from(`${h}.${c}`), (globalThis as any).__fcmPublicKey, Buffer.from(sig, "base64url"));
    expect(ok).toBe(true);
  });

  it("caches the access token across sends", async () => {
    const m = mockFetch([{ status: 200 }, { status: 200 }]);
    const created = createFcmTransport({ serviceAccountPath: saPath, fetchImpl: m.fetchImpl as any });
    if (!created.ok) throw new Error(created.error);
    await created.transport.send(fcmToken, payload);
    await created.transport.send(fcmToken, payload);
    expect(m.tokenCalls).toHaveLength(1);
  });

  it("UNREGISTERED → gone (pruned by the dispatcher)", async () => {
    const m = mockFetch([
      { status: 404, body: { error: { status: "NOT_FOUND", details: [{ errorCode: "UNREGISTERED" }] } } },
    ]);
    const created = createFcmTransport({ serviceAccountPath: saPath, fetchImpl: m.fetchImpl as any });
    if (!created.ok) throw new Error(created.error);
    const registry = createPushTokenRegistry({ path: path.join(tmpDir, "fcm-tokens.json") });
    const r = registry.add({ deviceToken: "device-token-1", transport: "fcm" });
    const d = createPushDispatcher({
      registry,
      transports: { fcm: created.transport },
      coalesceWindowMs: 5_000,
      getSession: (id) => ({ id, cwd: "/p" }) as any,
      logger: quiet,
    });
    d.fanout("abc", { eventType: "agent_end", after: { status: "idle" }, unreadEdge: true });
    await flush();
    expect(r.ok && registry.get(r.token.id)).toBeFalsy();
  });

  it("a missing service-account file disables FCM with a push.errors entry, without crashing", () => {
    const created = createFcmTransport({ serviceAccountPath: path.join(tmpDir, "missing.json") });
    expect(created.ok).toBe(false);

    const service = createPushService({
      config: { enabled: true, coalesceWindowMs: 30_000, fcm: { serviceAccountPath: path.join(tmpDir, "missing.json") } },
      dataDir: tmpDir,
      getSession: () => undefined,
      selfPort: () => null,
      logger: quiet,
    });
    expect(service.errors.some((e) => /fcm/i.test(e))).toBe(true);
    service.shutdown();
  });
});
