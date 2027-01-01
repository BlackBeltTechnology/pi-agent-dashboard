/** Logs and caching (test-plan #E13). See change: add-dictation-plugin. */
import { describe, expect, it } from "vitest";
import { dictationApp, MODEL, PREPARE, refuse } from "./helpers.js";

describe("logging (#E13)", () => {
  it("one entry per failed preparation: engine, language, error code, duration; no key or hint", async () => {
    const { app, logs, stored } = await dictationApp({ prepare: refuse("key-lacks-permission") });
    stored.set("cloudy.apiKey", "sk-test-123");
    // A client that sends more than it should: the schema drops the hints.
    const r = await app.inject({ ...PREPARE, payload: { ...PREPARE.payload, hints: ["Ceph"] } });
    expect(r.statusCode).toBe(502);
    expect(r.json()).toEqual({ error: "key-lacks-permission" });
    expect(r.headers["cache-control"]).toBe("no-store");
    expect(logs).toHaveLength(1);
    expect(logs[0]).toMatch(/^prepare engine=cloudy language=hu\+en outcome=failed error=key-lacks-permission ms=\d+$/);
    expect(logs.join()).not.toMatch(/sk-test-123|Ceph/);
    await app.close();
  });

  it("a successful ticket is not cacheable and not logged", async () => {
    const { app, logs } = await dictationApp();
    const r = await app.inject(PREPARE);
    expect(r.json()).toEqual({ ticket: { key: "short-lived" } });
    expect(r.headers["cache-control"]).toBe("no-store");
    expect(logs).toEqual([expect.stringMatching(/^prepare engine=cloudy .*outcome=ok ms=\d+$/)]);
    expect(logs.join()).not.toContain("short-lived");
    await app.close();
  });

  it("logs the trial of a new key, without the key", async () => {
    const { app, logs } = await dictationApp({ prepare: refuse("key-refused") });
    await app.inject({ method: "PUT", url: "/api/plugins/dictation/credential", payload: { engine: "cloudy", key: "apiKey", value: "sk-new-9" } });
    expect(logs).toEqual([expect.stringMatching(/^prepare engine=cloudy .*error=key-refused/)]);
    expect(logs.join()).not.toContain("sk-new-9");
    await app.close();
  });

  it("logs a download with its outcome", async () => {
    const { app, logs, assets } = await dictationApp();
    expect((await app.inject({ method: "POST", url: "/api/plugins/dictation/install", payload: { engine: "local", language: "en" } })).statusCode).toBe(202);
    await assets.install([MODEL]);
    await expect.poll(() => logs).toEqual([expect.stringMatching(/^install engine=local language=en outcome=ok ms=\d+$/)]);
    await app.close();
  });
});
