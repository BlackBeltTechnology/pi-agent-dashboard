/**
 * Client calls of the tutorial's screenshot routes: request shape and the never-throws contract.
 * See change: add-welcome-tutorial (task 5.8).
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { refreshWelcomeShots, resetWelcomeShots } from "../welcome-shots-api.js";

const fetchMock = vi.fn();
afterEach(() => {
  fetchMock.mockReset();
  vi.unstubAllGlobals();
});
const reply = (body: unknown, status = 200, type = "application/json") =>
  new Response(typeof body === "string" ? body : JSON.stringify(body), { status, headers: { "content-type": type } });

describe("welcome shots API", () => {
  it("refresh POSTs {lang} and returns the server's data", async () => {
    vi.stubGlobal("fetch", fetchMock);
    fetchMock.mockResolvedValue(reply({ success: true, data: { ok: true, lang: "hu", produced: 1, skipped: 0, failed: 0, failures: [] } }));
    expect(await refreshWelcomeShots("hu")).toMatchObject({ ok: true, produced: 1 });
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("/api/welcome-shots/refresh");
    expect(init.method).toBe("POST");
    expect(JSON.parse(init.body as string)).toEqual({ lang: "hu" });
  });

  it("reset POSTs /reset", async () => {
    vi.stubGlobal("fetch", fetchMock);
    fetchMock.mockResolvedValue(reply({ success: true, data: { ok: true, restored: true, files: 3 } }));
    expect(await resetWelcomeShots()).toEqual({ ok: true, restored: true, files: 3 });
    expect(fetchMock.mock.calls[0][0]).toBe("/api/welcome-shots/reset");
  });

  it("never throws: HTTP errors, HTML bodies and network failures become a `failed` result", async () => {
    vi.stubGlobal("fetch", fetchMock);
    fetchMock.mockResolvedValueOnce(reply({ success: false, error: "lang must be one of en, hu, zh-CN" }, 400));
    expect(await refreshWelcomeShots("fr")).toEqual({ ok: false, code: "failed", message: "lang must be one of en, hu, zh-CN" });
    fetchMock.mockResolvedValueOnce(reply("<html>gateway</html>", 502, "text/html"));
    expect(await resetWelcomeShots()).toMatchObject({ ok: false, code: "failed" });
    fetchMock.mockRejectedValueOnce(new Error("offline"));
    expect(await refreshWelcomeShots("en")).toEqual({ ok: false, code: "failed", message: "offline" });
  });
});
