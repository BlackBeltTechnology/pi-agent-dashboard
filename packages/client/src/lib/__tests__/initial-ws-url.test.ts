/**
 * The page connects to the server that served it; a last server saved by an earlier version is ignored
 * and left in place. See change: open-remote-server-in-new-tab (test-plan E5, E6).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getInitialWsUrl, serverAddress } from "../api/page-server.js";

const SAVED = "pi-dashboard-last-server";

const setBridge = (on: boolean) => {
  if (on) (window as unknown as { piDashboard?: unknown }).piDashboard = { openServerWindow: async () => ({ ok: true }) };
  else delete (window as unknown as { piDashboard?: unknown }).piDashboard;
};

beforeEach(() => localStorage.clear());
afterEach(() => {
  setBridge(false);
  localStorage.clear();
  vi.unstubAllGlobals();
});

describe("getInitialWsUrl (E5)", () => {
  it.each([
    ["http://localhost:8000/", "ws://localhost:8000/ws"],
    ["https://imac.example.ts.net/session/1", "wss://imac.example.ts.net/ws"],
    ["http://[fd7a::1]:8000/", "ws://[fd7a::1]:8000/ws"],
  ])("page %s connects to %s, whatever was saved", (page, want) => {
    localStorage.setItem(SAVED, "192.168.16.204:8000");
    vi.stubGlobal("location", new URL(page));
    for (const electron of [false, true]) {
      setBridge(electron);
      expect(getInitialWsUrl()).toBe(want);
    }
    expect(localStorage.getItem(SAVED)).toBe("192.168.16.204:8000");
  });
});

describe("serverAddress (E6)", () => {
  it.each([
    ["ws://localhost:8000/ws", { host: "localhost", port: 8000 }],
    ["wss://imac.example.ts.net/ws", { host: "imac.example.ts.net", port: 443 }],
    ["ws://imac.lan/ws", { host: "imac.lan", port: 80 }],
  ])("%s", (url, want) => {
    expect(serverAddress(url)).toEqual(want);
  });
});
