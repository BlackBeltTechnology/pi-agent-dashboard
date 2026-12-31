/**
 * Browser tab: selecting another server opens that server's own address in a new tab (#1445).
 * See change: open-remote-server-in-new-tab (test-plan E1–E3, E6).
 */
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { listKnownServers } from "../../lib/api/known-servers-api.js";
import { ServerSelector } from "../connectivity/ServerSelector.js";

vi.mock("../../lib/api/known-servers-api.js", () => ({
  listKnownServers: vi.fn(async () => []),
  probeKnownServer: vi.fn(async () => null),
  probeKnownServerResult: vi.fn(async () => null),
  acceptKnownServerMove: vi.fn(async () => true),
}));
vi.mock("../../lib/pairing/pair-protocol.js", async (orig) =>
  (await import("./selector-identity-mock.js")).pairProtocolMock(await orig<typeof import("../../lib/pairing/pair-protocol.js")>()),
);

const SAVED = "pi-dashboard-last-server";
type Reply = "ok" | "denied" | "dead";
let reply: Reply;
const open = vi.fn();
const socket = vi.fn();

const server = (host: string, port: number, scheme: "http" | "https") => ({
  host, port, label: `srv ${host}`, addedAt: "2026-01-01T00:00:00Z", routes: [{ host, port, scheme, source: "saved" as const }],
});

beforeEach(() => {
  reply = "ok";
  open.mockReset();
  socket.mockReset();
  localStorage.clear();
  localStorage.setItem(SAVED, "old.example:8000");
  vi.stubGlobal("open", open);
  vi.stubGlobal("WebSocket", socket);
  vi.stubGlobal("fetch", vi.fn(async () => {
    if (reply === "dead") throw new Error("refused");
    if (reply === "denied") return { ok: false, status: 403, json: async () => ({ error: "network_not_allowed" }) } as Response;
    return { ok: true, status: 200, json: async () => ({ ok: true }) } as Response;
  }));
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  localStorage.clear();
});

async function openMenu(saved: ReturnType<typeof server>[], props: { currentHost?: string; currentPort?: number } = {}) {
  vi.mocked(listKnownServers).mockResolvedValue(saved);
  render(<ServerSelector currentHost="localhost" currentPort={8000} connected={true} {...props} />);
  await act(async () => {});
  fireEvent.click(screen.getByTestId("connection-chip"));
  await act(async () => {});
}
const row = (host: string) => screen.getByRole("menuitemradio", { name: new RegExp(`srv ${host.replace(/[.[\]]/g, "\\$&")}`) });

describe("selecting a remote server in a browser tab", () => {
  it.each([
    ["imac.example.ts.net", 443, "https", "https://imac.example.ts.net:443"],
    ["192.168.16.204", 8000, "http", "http://192.168.16.204:8000"],
    ["fd7a::1", 8000, "http", "http://[fd7a::1]:8000"],
  ] as const)("E1/E2 %s:%i (%s) opens %s and leaves this page alone", async (host, port, scheme, want) => {
    await openMenu([server(host, port, scheme)]);
    await waitFor(() => expect(row(host).textContent).toMatch(/Available/));
    fireEvent.click(row(host));
    expect(open.mock.calls).toEqual([[want, "_blank", "noopener,noreferrer"]]);
    expect(socket).not.toHaveBeenCalled();
    expect(localStorage.getItem(SAVED)).toBe("old.example:8000");
    await waitFor(() => expect(screen.queryByRole("menu")).toBeNull());
  });

  it.each([["denied"], ["dead"]] as const)("E3 a %s entry opens nothing", async (state) => {
    reply = state;
    await openMenu([server("imac.lan", 8000, "http")]);
    await waitFor(() => expect(row("imac.lan").getAttribute("aria-disabled")).toBe("true"));
    await waitFor(() => expect(row("imac.lan").textContent).not.toMatch(/Checking/));
    fireEvent.click(row("imac.lan"));
    fireEvent.keyDown(row("imac.lan"), { key: "Enter" });
    expect(open).not.toHaveBeenCalled();
  });

  it("E3/E6 the current server on a default port is marked current and only closes the menu", async () => {
    await openMenu([server("imac.example.ts.net", 443, "https")], { currentHost: "imac.example.ts.net", currentPort: 443 });
    const current = row("imac.example.ts.net");
    expect(current.getAttribute("aria-checked")).toBe("true");
    fireEvent.click(current);
    expect(open).not.toHaveBeenCalled();
    await waitFor(() => expect(screen.queryByRole("menu")).toBeNull());
  });
});
