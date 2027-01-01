/** 20 prepares per minute and user (test-plan #E12). See change: add-dictation-plugin. */
import rateLimit from "@fastify/rate-limit";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { dictationApp, PREPARE } from "./helpers.js";

beforeEach(() => void vi.useFakeTimers({ toFake: ["Date"], now: 1_000_000 }));
afterEach(() => void vi.useRealTimers());

describe("prepare limit (#E12)", () => {
  it("refuses the 21st with a retry time, without asking the provider, and only for that user", async () => {
    const { app, prepared } = await dictationApp({ userOf: (r) => (r as { headers: Record<string, string> }).headers["x-user"] });
    const call = (user: string) => app.inject({ ...PREPARE, headers: { "x-user": user } });
    for (let i = 1; i <= 20; i++) expect((await call("a")).statusCode, `call ${i}`).toBe(200);
    const refused = await call("a");
    expect(refused.statusCode).toBe(429);
    expect(Number(refused.headers["retry-after"])).toBeGreaterThan(0);
    expect(prepared).toHaveLength(20);

    expect((await call("b")).statusCode).toBe(200);
    vi.setSystemTime(1_000_000 + 60_001);
    expect((await call("a")).statusCode).toBe(200);
    await app.close();
  });

  it("is per user also beside the host's own limiter, which reads route limits too", async () => {
    const { app } = await dictationApp({
      before: (a) => void a.register(rateLimit, { global: true, max: 100_000, timeWindow: "1 minute", allowList: ["127.0.0.1"] }),
      userOf: (r) => (r as { headers: Record<string, string> }).headers["x-user"],
    });
    const call = (user: string) => app.inject({ ...PREPARE, headers: { "x-user": user }, remoteAddress: "192.168.1.9" });
    for (let i = 0; i < 20; i++) expect((await call("a")).statusCode).toBe(200);
    expect((await call("a")).statusCode).toBe(429);
    expect((await call("b")).statusCode).toBe(200);
    await app.close();
  });

  it("counts an IPv6 network as one address", async () => {
    const { app } = await dictationApp();
    const call = (remoteAddress: string) => app.inject({ ...PREPARE, remoteAddress });
    for (let i = 0; i < 20; i++) await call(`2001:db8:1:2::${i + 1}`);
    expect((await call("2001:db8:1:2:ffff::9")).statusCode).toBe(429);
    expect((await call("2001:db8:1:3::1")).statusCode).toBe(200);
    await app.close();
  });

  it("counts per address when the user is not known", async () => {
    const { app } = await dictationApp();
    const call = (remoteAddress: string) => app.inject({ ...PREPARE, remoteAddress });
    for (let i = 0; i < 20; i++) await call("10.0.0.1");
    expect((await call("10.0.0.1")).statusCode).toBe(429);
    expect((await call("10.0.0.2")).statusCode).toBe(200);
    await app.close();
  });
});
